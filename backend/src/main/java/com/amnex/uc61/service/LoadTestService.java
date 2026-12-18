package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.web.ApiException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Real loopback HTTP test of the public read-only requirements endpoint. Never targets arbitrary URLs or third parties. */
@Service
public class LoadTestService {
    private final JdbcClient jdbc;
    private final AuditService audit;
    private final String port;
    private final boolean enabled;
    private final AtomicBoolean running=new AtomicBoolean(false);
    public LoadTestService(JdbcClient jdbc,AuditService audit,@Value("${server.port:8080}") String port,
        @Value("${RELIEFMATCH_LOAD_TEST_ENABLED:false}") boolean enabled){
        this.jdbc=jdbc;this.audit=audit;this.port=port;this.enabled=enabled;
    }
    public record Request(int requests,int concurrency,int p95Target,double successTarget){}
    private record Result(boolean success,double ms){}
    public Map<String,Object> status(){
        var rows=jdbc.sql("""
          SELECT id,started_by AS "startedBy",to_char(started_at AT TIME ZONE 'Asia/Kolkata','DD Mon YYYY HH24:MI:SS') AS "startedAt",
          request_count AS requests,concurrency,target_p95 AS "p95Target",target_success AS "successTarget",status,
          successes,failures,p50_ms AS "p50",p95_ms AS "p95",p99_ms AS "p99",max_ms AS "max",
          duration_ms AS "durationMs",passed,failure_detail AS "failureDetail"
          FROM relief_load_test ORDER BY id DESC LIMIT 30
          """).query().listOfRows();
        return Map.of("enabled",enabled,"running",running.get(),"runs",rows);
    }
    public long start(CurrentUser user,Request req){
        if(!enabled)throw new ApiException(HttpStatus.FORBIDDEN,"Load testing is disabled. Use an isolated test stack with RELIEFMATCH_LOAD_TEST_ENABLED=true.");
        if(req==null||req.requests()<10||req.requests()>1000||req.concurrency()<1||req.concurrency()>req.requests()||
            req.p95Target()<100||req.p95Target()>30000||!Double.isFinite(req.successTarget())||req.successTarget()<1||req.successTarget()>100)
            throw new ApiException(HttpStatus.BAD_REQUEST,"Choose 10–1000 requests, concurrency up to request count, and valid thresholds.");
        if(!running.compareAndSet(false,true))throw new ApiException(HttpStatus.CONFLICT,"Another load test is running.");
        try{
            long id=jdbc.sql("INSERT INTO relief_load_test(started_by,request_count,concurrency,target_p95,target_success,status) VALUES(?,?,?,?,?,'RUNNING') RETURNING id")
                .param(user.username()).param(req.requests()).param(req.concurrency()).param(req.p95Target()).param(req.successTarget()).query(Long.class).single();
            audit.log(user.username(),"LOAD_TEST_STARTED","run "+id+" · "+req.requests()+" requests, "+req.concurrency()+" max concurrent");
            Thread.startVirtualThread(()->run(id,user.username(),req));
            return id;
        }catch(RuntimeException e){running.set(false);throw e;}
    }
    private void run(long id,String username,Request req){
        long began=System.nanoTime();
        try(var client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).version(HttpClient.Version.HTTP_1_1).build();
            var exec=Executors.newVirtualThreadPerTaskExecutor()){
            Semaphore gates=new Semaphore(req.concurrency());
            var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+port+"/api/public/needs")).timeout(Duration.ofSeconds(15)).GET().build();
            List<Future<Result>> tasks=new ArrayList<>();
            for(int n=0;n<req.requests();n++)tasks.add(exec.submit(()->{
                gates.acquire();long time=System.nanoTime();
                try{int code=client.send(request,HttpResponse.BodyHandlers.discarding()).statusCode();
                    return new Result(code>=200&&code<300,(System.nanoTime()-time)/1e6);
                }catch(Exception e){return new Result(false,(System.nanoTime()-time)/1e6);}
                finally{gates.release();}
            }));
            int ok=0;double[] times=new double[req.requests()];int at=0;
            for(var task:tasks){Result r=task.get();if(r.success())ok++;times[at++]=r.ms();}
            Arrays.sort(times);double p95=percentile(times,.95);
            boolean pass=100.0*ok/req.requests()>=req.successTarget()&&p95<=req.p95Target();
            long duration=(System.nanoTime()-began)/1_000_000;
            jdbc.sql("UPDATE relief_load_test SET status='COMPLETE',finished_at=now(),successes=?,failures=?,p50_ms=?,p95_ms=?,p99_ms=?,max_ms=?,duration_ms=?,passed=? WHERE id=?")
                .param(ok).param(req.requests()-ok).param(percentile(times,.5)).param(p95).param(percentile(times,.99)).param(times[times.length-1]).param(duration).param(pass).param(id).update();
            audit.log(username,"LOAD_TEST_COMPLETED","run "+id+" · "+ok+"/"+req.requests()+" successful; p95 "+Math.round(p95)+" ms · "+(pass?"PASS":"FAIL"));
        }catch(Exception e){jdbc.sql("UPDATE relief_load_test SET status='FAILED',finished_at=now(),failure_detail='Test interrupted or internal service failure' WHERE id=?").param(id).update();}
        finally{running.set(false);}
    }
    private static double percentile(double[] values,double percentile){return values[Math.max(0,(int)Math.ceil(values.length*percentile)-1)];}
}
