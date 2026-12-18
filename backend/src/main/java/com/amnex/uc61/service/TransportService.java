package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.web.ApiException;
import com.amnex.uc61.web.Dto.PickupView;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;

/**
 * Pickup by a transport or courier partner, for donors who cannot bring the items themselves.
 *
 * A pickup moves through: REQUESTED (partner chosen by the system) -> ACCEPTED (partner agrees) ->
 * PICKED_UP (items collected) -> the camp confirms receipt. A partner who cannot do a job declines it and
 * the job goes to the next partner or back to the coordinator.
 *
 * In the hackathon build the partners work through their own sign-in in this app. A courier company's
 * booking service can be connected later behind the same four actions.
 */
@Service
public class TransportService {
    // A company alone does not see requests: an active approved transport account must be linked.
    private static final String STAFFED = "EXISTS (SELECT 1 FROM app_user u WHERE u.partner_id = p.id"
            + " AND u.role='TRANSPORT' AND u.active AND u.approval='APPROVED')";
    private static final String PICKUP_SELECT =
            "SELECT a.id, 'RM-' || lpad(a.id::text, 5, '0') AS tracking_code, u.display_name AS donor_name,"
            + " o.pickup_address, o.pickup_phone, o.area_name AS donor_area, i.name AS item_name, i.unit,"
            + " a.quantity, c.name AS camp_name, c.address AS camp_address, c.lat AS camp_lat, c.lon AS camp_lon,"
            + " c.contact_name AS camp_contact_name, c.contact_phone AS camp_contact_phone,"
            + " to_char(a.slot_start, 'DD Mon, HH24:MI') AS slot_start, to_char(a.slot_end, 'HH24:MI') AS slot_end,"
            + " a.pickup_status, a.status, a.partner_id, p.name AS partner_name,"
            + " CASE WHEN o.pickup_date IS NULL THEN NULL ELSE to_char(o.pickup_date, 'DD Mon YYYY') || ', '"
            + " || replace(o.pickup_window, '-', ' to ') END AS pickup_when"
            + " FROM allocation a JOIN offer_line l ON l.id = a.offer_line_id JOIN offer o ON o.id = l.offer_id"
            + " JOIN app_user u ON u.id = o.donor_id JOIN item i ON i.code = l.item_code"
            + " JOIN need n ON n.id = a.need_id JOIN camp c ON c.id = n.camp_id"
            + " LEFT JOIN transport_partner p ON p.id = a.partner_id"
            + " WHERE a.pickup_status IS NOT NULL AND a.status IN ('SCHEDULED', 'DELIVERED') ";
    private static final String PICKUP_ORDER = " ORDER BY (a.status = 'DELIVERED'), o.pickup_date NULLS LAST,"
            + " o.pickup_window, a.slot_start, a.id LIMIT 300";

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final NotificationService notifications;

    public TransportService(JdbcClient jdbc, AuditService audit, NotificationService notifications) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.notifications = notifications;
    }

    public List<Map<String, Object>> partners() {
        return jdbc.sql("SELECT p.id, p.name, p.kind, p.phone, p.districts, p.active,"
                        + " " + STAFFED + " AS \"hasActiveUser\", (SELECT count(*) FROM allocation a WHERE a.partner_id = p.id AND a.status = 'SCHEDULED')"
                        + "::int AS \"openJobs\" FROM transport_partner p ORDER BY p.name")
                .query().listOfRows();
    }

    /**
     * Starts a pickup for a scheduled delivery. The partner is chosen by the system: one that serves the camp's
     * district first, then the one with the fewest open jobs.
     */
    public void request(long allocationId, long campId, Long exceptPartnerId) {
        List<Long> partner = jdbc.sql("SELECT p.id FROM transport_partner p JOIN camp c ON c.id = ?"
                        + " WHERE p.active AND " + STAFFED + " AND p.id <> ? AND (SELECT count(*) FROM allocation a WHERE a.partner_id=p.id AND a.status='SCHEDULED') < p.max_open_jobs"
                        + " ORDER BY (p.districts ILIKE '%' || c.district || '%') DESC, (p.districts = 'ALL') DESC,"
                        + " (SELECT count(*) FROM allocation a WHERE a.partner_id = p.id AND a.status = 'SCHEDULED'),"
                        + " p.id LIMIT 1")
                .param(campId).param(exceptPartnerId == null ? -1L : exceptPartnerId)
                .query(Long.class).list();
        Long partnerId = partner.isEmpty() ? null : partner.get(0);
        jdbc.sql("UPDATE allocation SET pickup_status = 'REQUESTED', partner_id = ? WHERE id = ?")
                .param(partnerId).param(allocationId).update();
        String code = trackingCode(allocationId);
        if (partnerId == null) {
            notifications.toRole("COORDINATOR", "APPROVAL", "Pickup " + code + " has no transport partner."
                    + " Please assign one.", "pickups");
        } else {
            notifications.toPartner(partnerId, "PICKUP", "New pickup request " + code + ". Please accept or"
                    + " decline it.", "pickups");
        }
    }

    /** Recover only unaccepted requests assigned to a partner with no usable login.
     * Never move an accepted or collected job; an unassigned job stays with the coordinator.
     * This also runs at startup after the seed data is ready.
     */
    @Scheduled(fixedDelay=60000,initialDelay=60000)
    @Transactional
    public void recoverUnstaffedRequests() {
        var rows=jdbc.sql("SELECT a.id,n.camp_id,a.partner_id,o.donor_id FROM allocation a JOIN need n ON n.id=a.need_id"
                + " JOIN offer_line l ON l.id=a.offer_line_id JOIN offer o ON o.id=l.offer_id"
                + " WHERE a.status='SCHEDULED' AND a.pickup_status='REQUESTED' AND a.partner_id IS NOT NULL"
                + " AND NOT EXISTS(SELECT 1 FROM transport_partner p WHERE p.id=a.partner_id AND p.active AND " + STAFFED + ")"
                + " ORDER BY a.id LIMIT 100 FOR UPDATE OF a SKIP LOCKED").query().listOfRows();
        for (var row: rows) {
            long id=((Number)row.get("id")).longValue();
            request(id,((Number)row.get("camp_id")).longValue(),((Number)row.get("partner_id")).longValue());
            notifications.toUser(((Number)row.get("donor_id")).longValue(),"DELIVERY",
                "Pickup " + trackingCode(id) + " is being reassigned. Check your donation for the current transport partner.","my-offers");
            audit.log("system","PICKUP_REASSIGN_UNSTAFFED",trackingCode(id));
        }
    }

    // Distance is measured against the transporter's saved profile and scheduled route anchors.
    // Return bands, not donor coordinates: no names, phone numbers or exact addresses before acceptance.
    private static final String NEARBY_SQL = """
        WITH mine AS (SELECT p.id,p.max_open_jobs,me.lat,me.lon FROM transport_partner p JOIN app_user me ON me.partner_id=p.id
                         WHERE me.id=:user AND me.active AND me.approval='APPROVED' AND me.role='TRANSPORT' AND p.active),
        anchors AS (SELECT o.donor_lat,o.donor_lon,o.pickup_date,n.camp_id
                      FROM allocation a JOIN offer_line l ON l.id=a.offer_line_id JOIN offer o ON o.id=l.offer_id
                      JOIN need n ON n.id=a.need_id JOIN mine m ON a.partner_id=m.id
                      WHERE a.status='SCHEDULED' AND a.pickup_status IN ('ACCEPTED','PICKED_UP')),
        candidates AS (SELECT a.id,'RM-'||lpad(a.id::text,5,'0') AS "trackingCode",
                        i.name AS "itemName",i.unit,a.quantity,c.name AS "campName",c.district,
                        to_char(o.pickup_date,'DD Mon YYYY')||', '||replace(o.pickup_window,'-',' to ') AS "pickupWhen",
                        a.partner_id=m.id AS "assignedToYou",
                        CASE WHEN m.lat IS NULL OR m.lon IS NULL THEN NULL ELSE ST_DistanceSphere(
                          ST_MakePoint(o.donor_lon,o.donor_lat),ST_MakePoint(m.lon,m.lat))/1000 END AS base_km,
                        (SELECT min(ST_DistanceSphere(ST_MakePoint(o.donor_lon,o.donor_lat),
                          ST_MakePoint(h.donor_lon,h.donor_lat))/1000) FROM anchors h
                          WHERE h.pickup_date=o.pickup_date AND h.camp_id=c.id) AS route_km
                       FROM allocation a JOIN offer_line l ON l.id=a.offer_line_id JOIN offer o ON o.id=l.offer_id
                       JOIN item i ON i.code=l.item_code JOIN need n ON n.id=a.need_id JOIN camp c ON c.id=n.camp_id
                       CROSS JOIN mine m
                       WHERE a.status='SCHEDULED' AND a.pickup_status='REQUESTED'
                         AND o.delivery_mode='PICKUP' AND (:job=0 OR a.id=:job)
                         AND (a.partner_id=m.id OR (SELECT count(*) FROM allocation x
                              WHERE x.partner_id=m.id AND x.status='SCHEDULED')<m.max_open_jobs))
        SELECT id,"trackingCode","itemName",unit,quantity,"campName",district,"pickupWhen",
               coalesce("assignedToYou",false) AS "assignedToYou",
               coalesce(route_km<=25,false) AS "routeFit",
               greatest(5,ceil((CASE WHEN route_km<=25 THEN route_km ELSE base_km END)/5)*5)::int AS "withinKm"
        FROM candidates WHERE base_km<=50 OR route_km<=25
        ORDER BY coalesce(route_km<=25,false) DESC,"withinKm",id LIMIT 50
        """;

    public List<Map<String,Object>> nearby(CurrentUser user) {
        return nearby(user,0L);
    }

    private List<Map<String,Object>> nearby(CurrentUser user,long id) {
        return jdbc.sql(NEARBY_SQL).param("user",user.id()).param("job",id).query().listOfRows();
    }

    /** First committed acceptance wins. Confirm the request still exists and capacity/nearby eligibility still hold. */
    @Transactional
    public void claim(CurrentUser user,long id) {
        if(user.partnerId()==null)throw new ApiException(HttpStatus.FORBIDDEN,"Your account is not linked to a transport company");
        var rows=jdbc.sql("SELECT a.partner_id,a.pickup_status,o.donor_id,c.name AS camp_name FROM allocation a"
                +" JOIN offer_line l ON l.id=a.offer_line_id JOIN offer o ON o.id=l.offer_id"
                +" JOIN need n ON n.id=a.need_id JOIN camp c ON c.id=n.camp_id"
                +" WHERE a.id=? AND a.status='SCHEDULED' AND a.pickup_status='REQUESTED' FOR UPDATE OF a")
                .param(id).query().listOfRows();
        if(rows.isEmpty())throw new ApiException(HttpStatus.CONFLICT,"This pickup is no longer available. Refresh the list.");
        var company=jdbc.sql("SELECT p.name,p.phone FROM transport_partner p WHERE p.id=? AND p.active AND "+STAFFED+" FOR UPDATE OF p")
                .param(user.partnerId()).query().listOfRows();
        if(company.isEmpty()||nearby(user,id).isEmpty())
            throw new ApiException(HttpStatus.CONFLICT,"This pickup is no longer within your nearby list or your available capacity.");
        var row=rows.get(0);var partner=company.get(0);
        Long previous=row.get("partner_id")==null?null:((Number)row.get("partner_id")).longValue();
        jdbc.sql("UPDATE allocation SET partner_id=?,pickup_status='ACCEPTED' WHERE id=?")
                .param(user.partnerId()).param(id).update();
        String code=trackingCode(id);
        notifications.toUser(((Number)row.get("donor_id")).longValue(),"DELIVERY",
                "Pickup "+code+" confirmed by "+partner.get("name")+". Please coordinate collection with your transport partner: "+partner.get("phone")+".","my-offers");
        if(previous!=null&&!previous.equals(user.partnerId()))notifications.toPartner(previous,"PICKUP",
                "Pickup "+code+" was accepted by another nearby partner and is no longer in your queue.","pickups");
        audit.log(user.username(),"PICKUP_CLAIMED",code+" to partner "+user.partnerId());
    }

    /** A transport user sees the jobs of their own partner. Coordinators and admins see every pickup. */
    public List<PickupView> jobs(CurrentUser user) {
        if (user.hasAnyRole("COORDINATOR", "ADMIN")) {
            return jdbc.sql(PICKUP_SELECT + PICKUP_ORDER).query(PickupView.class).list();
        }
        if (user.partnerId() == null) {
            return List.of();
        }
        return jdbc.sql(PICKUP_SELECT + "AND a.partner_id = ?" + PICKUP_ORDER).param(user.partnerId())
                .query(PickupView.class).list();
    }

    @Transactional
    public void act(CurrentUser user, Long allocationId, String actionRaw) {
        String action = actionRaw == null ? "" : actionRaw.trim().toUpperCase().replace('-', '_');
        List<Map<String, Object>> rows = jdbc.sql("SELECT a.partner_id, a.pickup_status, o.donor_id, n.camp_id,"
                        + " c.name AS camp_name, p.name AS partner_name, p.phone AS partner_phone"
                        + " FROM allocation a JOIN offer_line l ON l.id = a.offer_line_id"
                        + " JOIN offer o ON o.id = l.offer_id JOIN need n ON n.id = a.need_id"
                        + " JOIN camp c ON c.id = n.camp_id LEFT JOIN transport_partner p ON p.id = a.partner_id"
                        + " WHERE a.id = ? AND a.status = 'SCHEDULED' AND a.pickup_status IS NOT NULL"
                        + " FOR UPDATE OF a")
                .param(allocationId).query().listOfRows();
        if (rows.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "No open pickup with this number");
        }
        Map<String, Object> row = rows.get(0);
        Long partnerId = row.get("partner_id") == null ? null : ((Number) row.get("partner_id")).longValue();
        boolean staff = user.hasAnyRole("COORDINATOR", "ADMIN");
        boolean own = user.hasAnyRole("TRANSPORT") && partnerId != null && partnerId.equals(user.partnerId());
        if (!staff && !own) {
            throw new ApiException(HttpStatus.FORBIDDEN, "This pickup belongs to another transport partner");
        }
        String status = String.valueOf(row.get("pickup_status"));
        if (partnerId == null && !action.equals("DECLINE")) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please assign a transport partner first");
        }
        Long donorId = ((Number) row.get("donor_id")).longValue();
        String code = trackingCode(allocationId);
        switch (action) {
            case "ACCEPT" -> {
                requireStatus(status, "REQUESTED");
                jdbc.sql("UPDATE allocation SET pickup_status = 'ACCEPTED' WHERE id = ?").param(allocationId)
                        .update();
                notifications.toUser(donorId, "DELIVERY", "Pickup " + code + " is confirmed. "
                        + row.get("partner_name") + " will collect the items from you and take them to "
                        + row.get("camp_name") + ". Their number: " + row.get("partner_phone") + ".", "my-offers");
            }
            case "PICKED_UP" -> {
                requireStatus(status, "ACCEPTED");
                jdbc.sql("UPDATE allocation SET pickup_status = 'PICKED_UP' WHERE id = ?").param(allocationId)
                        .update();
                notifications.toUser(donorId, "DELIVERY", "Pickup " + code + ": your items have been collected and"
                        + " are on the way to " + row.get("camp_name") + ".", "my-offers");
            }
            case "DECLINE" -> {
                if (status.equals("PICKED_UP")) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "The items have already been picked up");
                }
                request(allocationId, ((Number) row.get("camp_id")).longValue(), partnerId);
            }
            default -> throw new ApiException(HttpStatus.BAD_REQUEST, "Unknown pickup action");
        }
        audit.log(user.username(), "PICKUP_" + action, code);
    }

    /** A coordinator gives a pickup to a chosen partner. */
    @Transactional
    public void assign(CurrentUser user, Long allocationId, Long partnerId) {
        Integer known = partnerId == null ? 0 : jdbc.sql("SELECT count(*) FROM transport_partner p WHERE p.id = ?"
                + " AND p.active AND " + STAFFED).param(partnerId).query(Integer.class).single();
        if (known == 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Choose an active transport partner with an approved transport account.");
        }
        int changed = jdbc.sql("UPDATE allocation SET partner_id = ?, pickup_status = 'REQUESTED' WHERE id = ?"
                        + " AND status = 'SCHEDULED' AND pickup_status IN ('REQUESTED', 'ACCEPTED')")
                .param(partnerId).param(allocationId).update();
        if (changed == 0) {
            throw new ApiException(HttpStatus.NOT_FOUND, "No open pickup with this number");
        }
        String code = trackingCode(allocationId);
        notifications.toPartner(partnerId, "PICKUP", "Pickup " + code + " has been assigned to you. Please accept"
                + " or decline it.", "pickups");
        audit.log(user.username(), "PICKUP_ASSIGNED", code + " to partner " + partnerId);
    }

    public static String trackingCode(long allocationId) {
        return "RM-" + String.format("%05d", allocationId);
    }

    private static void requireStatus(String actual, String expected) {
        if (!expected.equals(actual)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "This pickup is already at another step. Please refresh.");
        }
    }
}
