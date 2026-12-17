package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Messages to people: where to deliver, thank-you notes, review results, work waiting for staff.
 * Every message is kept in one table. The app shows it in the notification bar, and the same table is the
 * outbox for an SMS provider: connecting one means sending each new row, nothing else changes.
 * Kind URGENT makes the app open a pop-up for the person, so that urgent work is not missed.
 */
@Service
public class NotificationService {
    private final JdbcClient jdbc;

    public NotificationService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void toUser(Long userId, String kind, String body, String link) {
        if (userId == null) {
            return;
        }
        jdbc.sql("INSERT INTO notification (user_id, kind, body, link) VALUES (?, ?, ?, ?)")
                .param(userId).param(kind).param(shorten(body)).param(link).update();
    }

    /** One message for every active user with this role (for example all coordinators). */
    public void toRole(String role, String kind, String body, String link) {
        jdbc.sql("INSERT INTO notification (user_id, kind, body, link)"
                        + " SELECT id, ?, ?, ? FROM app_user WHERE role = ? AND active")
                .param(kind).param(shorten(body)).param(link).param(role).update();
    }

    /** One message for every active user of a transport partner. */
    public void toPartner(Long partnerId, String kind, String body, String link) {
        if (partnerId == null) {
            return;
        }
        jdbc.sql("INSERT INTO notification (user_id, kind, body, link)"
                        + " SELECT id, ?, ?, ? FROM app_user WHERE partner_id = ? AND active")
                .param(kind).param(shorten(body)).param(link).param(partnerId).update();
    }

    /** The signed-in person's latest messages and how many are unread. */
    public Map<String, Object> inbox(CurrentUser user) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("unread", jdbc.sql("SELECT count(*) FROM notification WHERE user_id = ? AND read_at IS NULL")
                .param(user.id()).query(Integer.class).single());
        out.put("items", jdbc.sql("SELECT id, kind, body, link, to_char(created_at, 'DD Mon HH24:MI') AS \"at\","
                        + " (read_at IS NULL) AS unread FROM notification WHERE user_id = ?"
                        + " ORDER BY id DESC LIMIT 40")
                .param(user.id()).query().listOfRows());
        out.put("work", work(user));
        out.put("urgent", urgent(user));
        return out;
    }

    /** How much is waiting for this person, shown as numbers in the menu. */
    private Map<String, Object> work(CurrentUser user) {
        boolean lead = user.hasAnyRole("COORDINATOR", "ADMIN");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("reviews", lead ? count("SELECT count(*) FROM need WHERE status = 'PENDING'") : 0);
        out.put("proposals", lead ? count("SELECT count(*) FROM allocation WHERE status = 'PROPOSED'") : 0);
        out.put("registrations", user.hasAnyRole("ADMIN")
                ? count("SELECT count(*) FROM app_user WHERE approval = 'PENDING'") : 0);
        int pickups = 0;
        if (user.hasAnyRole("TRANSPORT") && user.partnerId() != null) {
            pickups = jdbc.sql("SELECT count(*) FROM allocation WHERE partner_id = ? AND status = 'SCHEDULED'"
                    + " AND pickup_status IN ('REQUESTED', 'ACCEPTED')").param(user.partnerId())
                    .query(Integer.class).single();
        } else if (lead) {
            pickups = count("SELECT count(*) FROM allocation WHERE status = 'SCHEDULED'"
                    + " AND pickup_status = 'REQUESTED' AND partner_id IS NULL");
        }
        out.put("pickups", pickups);
        out.put("locations", lead ? count("SELECT count(*) FROM camp WHERE status = 'PENDING'") : 0);
        // For a donor: questions "can you still give this?" that wait for an answer.
        out.put("standby", jdbc.sql("SELECT count(*) FROM standby WHERE donor_id = ? AND status = 'ASKED'")
                .param(user.id()).query(Integer.class).single());
        return out;
    }

    /** Urgent needs still waiting for verification: the app keeps these in front of coordinators. */
    private List<Map<String, Object>> urgent(CurrentUser user) {
        if (!user.hasAnyRole("COORDINATOR", "ADMIN")) {
            return List.of();
        }
        return jdbc.sql("SELECT n.id, n.quantity || ' ' || i.unit || ' of ' || i.name || ' at ' || c.name AS text,"
                        + " (EXTRACT(EPOCH FROM (LOCALTIMESTAMP - n.created_at)) / 60)::int AS \"waitingMinutes\""
                        + " FROM need n JOIN item i ON i.code = n.item_code JOIN camp c ON c.id = n.camp_id"
                        + " WHERE n.status = 'PENDING' AND n.priority = 'HIGH' ORDER BY n.id LIMIT 5")
                .query().listOfRows();
    }

    private int count(String sql) {
        return jdbc.sql(sql).query(Integer.class).single();
    }

    public void markRead(CurrentUser user) {
        jdbc.sql("UPDATE notification SET read_at = now() WHERE user_id = ? AND read_at IS NULL")
                .param(user.id()).update();
    }

    /** Everything sent, for the administrator. Phone numbers are shortened. */
    public List<Map<String, Object>> outbox() {
        return jdbc.sql("SELECT n.id, n.kind, n.body, u.display_name AS \"toName\", u.role AS \"toRole\","
                        + " CASE WHEN COALESCE(u.phone, '') = '' THEN '' ELSE 'xxxxxx' || right(u.phone, 4) END"
                        + " AS phone, to_char(n.created_at, 'DD Mon HH24:MI') AS \"at\","
                        + " (n.read_at IS NOT NULL) AS \"read\""
                        + " FROM notification n JOIN app_user u ON u.id = n.user_id ORDER BY n.id DESC LIMIT 200")
                .query().listOfRows();
    }

    private static String shorten(String body) {
        String text = body == null ? "" : body.trim();
        return text.length() > 600 ? text.substring(0, 597) + "..." : text;
    }
}
