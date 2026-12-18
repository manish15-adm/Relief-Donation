package com.amnex.uc61.config;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
/** Minimise retained location information and remove expired handover secrets. */
@Configuration
@EnableScheduling
public class TrackingCleanup {
    private final JdbcClient jdbc;
    public TrackingCleanup(JdbcClient jdbc){this.jdbc=jdbc;}
    @Scheduled(fixedDelay=60000,initialDelay=60000)
    public void clearExpired(){
        jdbc.sql("UPDATE relief_tracking t SET last_lat=NULL,last_lon=NULL,last_accuracy=NULL,last_location_at=NULL,location_partner=NULL,location_session=NULL FROM allocation a WHERE a.id=t.allocation_id AND t.last_location_at IS NOT NULL AND (t.last_location_at < now()-interval '5 minutes' OR a.status<>'SCHEDULED' OR a.partner_id IS DISTINCT FROM t.location_partner)").update();
        jdbc.sql("UPDATE relief_tracking SET pin_hash=NULL,pin_salt=NULL WHERE pin_hash IS NOT NULL AND pin_expires_at < now()").update();
    }
}
