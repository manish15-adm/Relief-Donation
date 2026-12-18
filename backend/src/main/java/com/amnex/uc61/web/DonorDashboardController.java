package com.amnex.uc61.web;

import com.amnex.uc61.security.AuthService;
import com.amnex.uc61.security.CurrentUser;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;

/** Personal totals count offers and deliveries, not incompatible quantities such as litres and pieces. */
@RestController
@RequestMapping("/api/donor-dashboard")
public class DonorDashboardController {
    private final JdbcClient jdbc;
    public DonorDashboardController(JdbcClient jdbc){this.jdbc=jdbc;}
    @GetMapping
    public Map<String,Object> totals(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user){
        AuthService.requireRole(user,"DONOR","ADMIN");
        return jdbc.sql("""
            WITH own_offers AS (SELECT id FROM offer WHERE donor_id=:donor),
            own_alloc AS (SELECT a.id,a.status,n.camp_id,t.proof_at FROM own_offers o
                JOIN offer_line l ON l.offer_id=o.id JOIN allocation a ON a.offer_line_id=l.id
                JOIN need n ON n.id=a.need_id LEFT JOIN relief_tracking t ON t.allocation_id=a.id)
            SELECT (SELECT count(*) FROM own_offers) AS "totalDonations",
                count(*) FILTER (WHERE status='SCHEDULED') AS "pendingDeliveries",
                count(*) FILTER (WHERE status='DELIVERED') AS "completedDeliveries",
                count(DISTINCT camp_id) FILTER (WHERE status='DELIVERED') AS "campsHelped",
                count(*) FILTER (WHERE status='PROPOSED') AS "awaitingApproval",
                count(*) FILTER (WHERE status='DELIVERED' AND proof_at IS NOT NULL) AS "verifiedReceipts",
                (SELECT count(*) FROM standby s JOIN offer_line l ON l.id=s.offer_line_id
                  JOIN own_offers o ON o.id=l.offer_id WHERE s.status IN ('WAITING','ASKED')) AS "standbyItems"
            FROM own_alloc
            """).param("donor",user.id()).query().singleRow();
    }
    @GetMapping("/deliveries")
    public List<Map<String,Object>> deliveries(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
            @RequestParam(name="status",defaultValue="SCHEDULED") String status,@RequestParam(name="offset",defaultValue="0") int offset){
        AuthService.requireRole(user,"DONOR","ADMIN");
        String wanted="DELIVERED".equals(status)?"DELIVERED":"SCHEDULED";
        return jdbc.sql("""
            SELECT a.id,o.id AS "offerId",i.name AS "itemName",i.unit,a.quantity,c.name AS "campName",
                a.status,a.pickup_status AS "pickupStatus",o.delivery_mode AS "deliveryMode",
                to_char(a.slot_start,'DD Mon YYYY, HH24:MI') AS "scheduledAt",
                to_char(a.delivered_at,'DD Mon YYYY, HH24:MI') AS "deliveredAt",
                to_char(t.proof_at AT TIME ZONE 'Asia/Kolkata','DD Mon YYYY, HH24:MI') AS "proofAt",
                (t.proof_at IS NOT NULL) AS verified
            FROM offer o JOIN offer_line l ON l.offer_id=o.id JOIN item i ON i.code=l.item_code
                JOIN allocation a ON a.offer_line_id=l.id JOIN need n ON n.id=a.need_id
                JOIN camp c ON c.id=n.camp_id LEFT JOIN relief_tracking t ON t.allocation_id=a.id
            WHERE o.donor_id=? AND a.status=?
            ORDER BY CASE WHEN a.status='DELIVERED' THEN a.delivered_at ELSE a.slot_start END DESC NULLS LAST,a.id DESC
            LIMIT 20 OFFSET ?
            """).param(user.id()).param(wanted).param(Math.max(0,offset)).query().listOfRows();
    }
}
