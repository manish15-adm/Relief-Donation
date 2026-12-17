package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.web.ApiException;
import com.amnex.uc61.web.Dto.StandbyAnswer;
import com.amnex.uc61.web.Dto.StandbyView;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Standby stock: items a donor offered that no camp needed at that moment.
 *
 * Nothing is collected and nothing is promised to a camp. The offer is only remembered. When a camp's need
 * for that item is verified later (or opens again because a delivery was cancelled), the donors on standby
 * are asked "can you still give this?", the most urgent need first and the nearest donor first. A donor who
 * says yes gets a delivery pass like for any other offer; one who says no is taken off the list and the next
 * donor is asked.
 */
@Service
public class StandbyService {
    private final JdbcClient jdbc;
    private final OfferService offers;
    private final NotificationService notifications;
    private final SettingsService settings;
    private final AuditService audit;

    public StandbyService(JdbcClient jdbc, OfferService offers, NotificationService notifications,
                          SettingsService settings, AuditService audit) {
        this.jdbc = jdbc;
        this.offers = offers;
        this.notifications = notifications;
        this.settings = settings;
        this.audit = audit;
    }

    /**
     * After an offer is saved: what camps accept but do not need right now goes on the standby list.
     * Returns how many lines were kept.
     */
    public int keep(Long offerId) {
        if (!settings.flag("standby")) {
            return 0;
        }
        List<Map<String, Object>> left = jdbc.sql("SELECT l.id, l.item_code, l.quantity - l.matched_qty AS open,"
                        + " o.donor_id, o.donor_lat, o.donor_lon, o.area_name, i.name, i.unit"
                        + " FROM offer_line l JOIN offer o ON o.id = l.offer_id JOIN item i ON i.code = l.item_code"
                        + " WHERE l.offer_id = ? AND i.accepted AND l.quantity > l.matched_qty"
                        + " AND o.method <> 'standby'"
                        + " AND NOT EXISTS (SELECT 1 FROM standby s WHERE s.offer_line_id = l.id) ORDER BY l.id")
                .param(offerId).query().listOfRows();
        if (left.isEmpty()) {
            return 0;
        }
        StringBuilder what = new StringBuilder();
        Long donorId = null;
        for (Map<String, Object> l : left) {
            donorId = ((Number) l.get("donor_id")).longValue();
            jdbc.sql("INSERT INTO standby (offer_line_id, donor_id, item_code, quantity, lat, lon, area_name)"
                            + " VALUES (?, ?, ?, ?, ?, ?, ?)")
                    .param(((Number) l.get("id")).longValue()).param(donorId).param(l.get("item_code"))
                    .param(((Number) l.get("open")).intValue()).param(((Number) l.get("donor_lat")).doubleValue())
                    .param(((Number) l.get("donor_lon")).doubleValue()).param(l.get("area_name")).update();
            what.append(what.length() > 0 ? ", " : "").append(l.get("open")).append(' ').append(l.get("unit"))
                    .append(" of ").append(l.get("name"));
        }
        notifications.toUser(donorId, "STANDBY", "No camp needs these right now, so they are on your standby"
                + " list: " + what + ". Please keep them with you. We will ask you as soon as a camp needs them.",
                "my-offers");
        // A need for the same item may already be open elsewhere (for example the donor gave to a chosen camp).
        sweep();
        return left.size();
    }

    /**
     * Asks donors on standby whenever a camp has an open, verified need for their item: the most urgent need
     * first, and for each need the nearest donors first, until enough has been asked for to cover it.
     * Safe to call at any time and from several requests at once. Returns how many donors were asked.
     */
    public int sweep() {
        if (!settings.flag("standby")) {
            return 0;
        }
        // A donor who was asked for a need that has been covered since goes back to waiting.
        jdbc.sql("UPDATE standby s SET status = 'WAITING', need_id = NULL, asked_at = NULL WHERE s.status = 'ASKED'"
                + " AND NOT EXISTS (SELECT 1 FROM need n WHERE n.id = s.need_id AND n.status = 'VERIFIED'"
                + " AND n.quantity > n.allocated)").update();
        List<Map<String, Object>> needs = jdbc.sql("SELECT n.id, n.item_code, (n.quantity - n.allocated) AS remaining,"
                        + " c.name AS camp_name, c.lat, c.lon, i.name AS item_name, i.unit, n.priority,"
                        + " COALESCE((SELECT SUM(s.quantity) FROM standby s WHERE s.need_id = n.id"
                        + " AND s.status = 'ASKED'), 0)::int AS asked"
                        + " FROM need n JOIN camp c ON c.id = n.camp_id JOIN item i ON i.code = n.item_code"
                        + " WHERE n.status = 'VERIFIED' AND n.quantity > n.allocated AND EXISTS (SELECT 1"
                        + " FROM standby s WHERE s.item_code = n.item_code AND s.status = 'WAITING')"
                        + " ORDER BY CASE n.priority WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END, n.id"
                        + " LIMIT 200")
                .query().listOfRows();
        int asked = 0;
        for (Map<String, Object> n : needs) {
            long needId = ((Number) n.get("id")).longValue();
            int toAsk = ((Number) n.get("remaining")).intValue() - ((Number) n.get("asked")).intValue();
            if (toAsk <= 0) {
                continue;
            }
            List<Map<String, Object>> donors = jdbc.sql("SELECT s.id, s.donor_id, s.quantity FROM standby s"
                            + " WHERE s.item_code = :item AND s.status = 'WAITING'"
                            + " ORDER BY ST_DistanceSphere(ST_SetSRID(ST_MakePoint(s.lon, s.lat), 4326),"
                            + " ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)), s.id LIMIT 50")
                    .param("item", n.get("item_code")).param("lon", ((Number) n.get("lon")).doubleValue())
                    .param("lat", ((Number) n.get("lat")).doubleValue()).query().listOfRows();
            for (Map<String, Object> d : donors) {
                if (toAsk <= 0) {
                    break;
                }
                long standbyId = ((Number) d.get("id")).longValue();
                // The status check makes sure one standby row is asked for one need only, even with two sweeps.
                int changed = jdbc.sql("UPDATE standby SET status = 'ASKED', need_id = ?, asked_at = now()"
                        + " WHERE id = ? AND status = 'WAITING'").param(needId).param(standbyId).update();
                if (changed == 0) {
                    continue;
                }
                int quantity = ((Number) d.get("quantity")).intValue();
                boolean urgent = "HIGH".equals(n.get("priority"));
                notifications.toUser(((Number) d.get("donor_id")).longValue(), "STANDBY",
                        (urgent ? "Urgent: " : "") + n.get("camp_name") + " now needs " + n.get("item_name")
                                + ". You have " + quantity + " " + n.get("unit") + " on your standby list. Can you"
                                + " still give them? Please answer under My donations.", "my-offers");
                toAsk -= quantity;
                asked++;
            }
        }
        return asked;
    }

    /** The donor's own standby list: questions waiting for an answer first. */
    public List<StandbyView> mine(CurrentUser user) {
        return jdbc.sql(OfferService.STANDBY_SELECT + "WHERE s.donor_id = ? AND s.status IN ('WAITING', 'ASKED')"
                        + " ORDER BY (s.status = 'ASKED') DESC, s.id DESC LIMIT 50")
                .param(user.id()).query(StandbyView.class).list();
    }

    /** For coordinators: everything on standby, and the total for each item. */
    public Map<String, Object> overview() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", jdbc.sql(OfferService.STANDBY_SELECT + "WHERE s.status IN ('WAITING', 'ASKED')"
                + " ORDER BY (s.status = 'ASKED') DESC, s.id DESC LIMIT 300").query(StandbyView.class).list());
        out.put("totals", jdbc.sql("SELECT s.item_code AS \"itemCode\", i.name AS \"itemName\", i.unit,"
                        + " SUM(s.quantity)::int AS quantity, count(DISTINCT s.donor_id)::int AS donors,"
                        + " (count(*) FILTER (WHERE s.status = 'ASKED'))::int AS asked"
                        + " FROM standby s JOIN item i ON i.code = s.item_code"
                        + " WHERE s.status IN ('WAITING', 'ASKED') GROUP BY s.item_code, i.name, i.unit"
                        + " ORDER BY quantity DESC, i.name")
                .query().listOfRows());
        return out;
    }

    /**
     * The donor's answer. Yes: a delivery is made for what the camp still needs. No: the items are taken off
     * the standby list. Either way the next donors are asked if the need is still open.
     */
    public Map<String, Object> answer(CurrentUser user, Long standbyId, StandbyAnswer a) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (a != null && Boolean.TRUE.equals(a.yes())) {
            Long offerId = offers.giveFromStandby(user, standbyId, a.deliveryMode(), a.pickupAddress(),
                    a.pickupPhone(), a.pickupDate(), a.pickupWindow());
            out.put("given", offerId != null);
            out.put("offerId", offerId);
            out.put("message", offerId != null ? "Thank you. Your delivery details are ready."
                    : "Thank you. Other donors covered this need a moment ago, so your items stay on standby.");
        } else {
            int changed = jdbc.sql("UPDATE standby SET status = 'WITHDRAWN', need_id = NULL, closed_at = now()"
                            + " WHERE id = ? AND donor_id = ? AND status IN ('WAITING', 'ASKED')")
                    .param(standbyId).param(user.id()).update();
            if (changed == 0) {
                throw new ApiException(HttpStatus.NOT_FOUND, "Nothing on your standby list has this number");
            }
            audit.log(user.username(), "STANDBY_WITHDRAWN", "standby " + standbyId);
            out.put("given", false);
            out.put("offerId", null);
            out.put("message", "Removed from your standby list. Thank you for telling us.");
        }
        sweep();
        return out;
    }
}
