package com.amnex.uc61.security;
import com.amnex.uc61.service.AuditService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;
import org.slf4j.LoggerFactory;
@Component
public class ActivityAuditInterceptor implements HandlerInterceptor {
    private final AuditService audit;
    public ActivityAuditInterceptor(AuditService audit){this.audit=audit;}
    @Override public void afterCompletion(HttpServletRequest req,HttpServletResponse res,Object handler,Exception ex){
        Object raw=req.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
        if(raw==null)return;
        String route=raw.toString(),method=req.getMethod();
        boolean read=method.equals("GET"), sensitive=route.equals("/api/audit")||route.equals("/api/admin/receipts")||route.equals("/api/admin/users")||route.endsWith("/photo");
        if(method.equals("OPTIONS")||(read&&!sensitive&&res.getStatus()<400))return;
        if(route.endsWith("/location")&&(method.equals("POST")||method.equals("PUT")))return;
        CurrentUser user=(CurrentUser)req.getAttribute(CurrentUser.REQUEST_ATTRIBUTE);
        try{audit.log(user==null?"anonymous":user.username(),"WEB_ACTIVITY",method+" "+route+" · HTTP "+res.getStatus()+(user==null?"":" · user #"+user.id()));}
        catch(RuntimeException e){LoggerFactory.getLogger(getClass()).warn("Website activity log could not be recorded");}
    }
}
