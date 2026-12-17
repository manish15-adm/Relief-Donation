package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.web.ApiException;
import com.amnex.uc61.web.Dto.PickupView;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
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
                        + " (SELECT count(*) FROM allocation a WHERE a.partner_id = p.id AND a.status = 'SCHEDULED')"
                        + "::int AS \"openJobs\" FROM transport_partner p ORDER BY p.name")
                .query().listOfRows();
    }

    /**
     * Starts a pickup for a scheduled delivery. The partner is chosen by the system: one that serves the camp's
     * district first, then the one with the fewest open jobs.
     */
    public void request(long allocationId, long campId, Long exceptPartnerId) {
        List<Long> partner = jdbc.sql("SELECT p.id FROM transport_partner p JOIN camp c ON c.id = ?"
                        + " WHERE p.active AND p.id <> ?"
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
                    + " Please assign one.", "deliveries");
        } else {
            notifications.toPartner(partnerId, "PICKUP", "New pickup request " + code + ". Please accept or"
                    + " decline it.", "pickups");
        }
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
        Integer known = partnerId == null ? 0 : jdbc.sql("SELECT count(*) FROM transport_partner WHERE id = ?"
                + " AND active").param(partnerId).query(Integer.class).single();
        if (known == 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose a transport partner");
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
