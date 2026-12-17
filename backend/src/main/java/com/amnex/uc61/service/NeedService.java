package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.web.ApiException;
import com.amnex.uc61.web.Dto.CheckView;
import com.amnex.uc61.web.Dto.NeedBatchRequest;
import com.amnex.uc61.web.Dto.NeedItem;
import com.amnex.uc61.web.Dto.NeedRequest;
import com.amnex.uc61.web.Dto.NeedView;
import com.amnex.uc61.web.Dto.OpenNeedView;
import com.amnex.uc61.web.Dto.ReviewView;
import com.amnex.uc61.web.Dto.VerifyRequest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Need posting and verification (FR-001), open needs for donors, and the live board data (FR-005). */
@Service
public class NeedService {
    private static final Set<String> PRIORITIES = Set.of("HIGH", "MEDIUM", "LOW");
    private static final Set<String> METHODS = Set.of("PHONE_CALL", "SITE_VISIT", "PHOTO_EVIDENCE", "CAMP_RECORDS");
    private static final String NEED_SELECT =
            "SELECT n.id, n.camp_id, c.name AS camp_name, c.district, n.item_code, i.name AS item_name, i.unit,"
            + " n.quantity, n.allocated, n.delivered, n.priority, n.status, n.note,"
            + " COALESCE(u.display_name, 'System') AS posted_by,"
            + " to_char(n.created_at, 'DD Mon HH24:MI') AS created_at,"
            + " n.people_affected, n.stock_on_hand, n.requested_quantity,"
            + " v.display_name AS verified_by_name, to_char(n.verified_at, 'DD Mon HH24:MI') AS verified_at,"
            + " n.verify_method, n.verify_note, n.reject_reason,"
            + " c.status AS camp_status, c.people AS camp_people, c.lat AS camp_lat, c.lon AS camp_lon,"
            + " c.address AS camp_address, c.contact_name AS camp_contact_name,"
            + " c.contact_phone AS camp_contact_phone,"
            + " EXISTS (SELECT 1 FROM stored_file f WHERE f.kind = 'NEED_PROOF' AND f.ref_id = n.id) AS has_proof,"
            + " (EXTRACT(EPOCH FROM (LOCALTIMESTAMP - n.created_at)) / 60)::int AS waiting_minutes"
            + " FROM need n JOIN camp c ON c.id = n.camp_id JOIN item i ON i.code = n.item_code"
            + " LEFT JOIN app_user u ON u.id = n.posted_by LEFT JOIN app_user v ON v.id = n.verified_by ";
    private static final String PRIORITY_ORDER =
            " CASE n.priority WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END ";

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final FileService files;
    private final NotificationService notifications;

    public NeedService(JdbcClient jdbc, AuditService audit, FileService files, NotificationService notifications) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.files = files;
        this.notifications = notifications;
    }

    @Transactional
    public NeedView create(CurrentUser user, NeedRequest req) {
        if (req == null || req.campId() == null || req.itemCode() == null || req.quantity() == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Camp, item and quantity are required");
        }
        return createAll(user, req.campId(), req.proofBase64(), req.peopleAffected(), req.note(),
                List.of(new NeedItem(req.itemCode(), req.quantity(), req.priority(), req.stockOnHand()))).get(0);
    }

    /**
     * Several items for one camp in one go: one proof photo, one note, and for each item its own quantity and
     * urgency. Each item becomes its own request, so the coordinator can verify, correct or send back each one.
     * Either all of them are saved or none.
     */
    @Transactional
    public List<NeedView> createBatch(CurrentUser user, NeedBatchRequest req) {
        if (req == null || req.campId() == null || req.items() == null || req.items().isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose the camp and at least one item");
        }
        if (req.items().size() > 12) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please post at most 12 items at a time");
        }
        return createAll(user, req.campId(), req.proofBase64(), req.peopleAffected(), req.note(), req.items());
    }

    private List<NeedView> createAll(CurrentUser user, Long campId, String proofBase64, Integer peopleAffected,
                                     String note, List<NeedItem> items) {
        checkOptionalCount(peopleAffected, "People affected");
        // A volunteer must attach proof (a photo of the camp, the store room or the written request).
        PhotoCheck.Photo proof = null;
        if (proofBase64 != null && !proofBase64.isBlank()) {
            proof = PhotoCheck.read(proofBase64, "a proof photo");
        } else if (user.hasAnyRole("VOLUNTEER")) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please attach a proof photo: the camp, the empty store"
                    + " or the written request from the camp in-charge");
        }
        List<Map<String, Object>> camp = jdbc.sql("SELECT status, added_by, name FROM camp WHERE id = ?")
                .param(campId).query().listOfRows();
        if (camp.isEmpty() || "REJECTED".equals(camp.get(0).get("status"))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Unknown camp");
        }
        if ("PENDING".equals(camp.get(0).get("status")) && !user.hasAnyRole("COORDINATOR", "ADMIN")) {
            Number addedBy = (Number) camp.get(0).get("added_by");
            if (addedBy == null || addedBy.longValue() != user.id().longValue()) {
                throw new ApiException(HttpStatus.BAD_REQUEST,
                        "This camp location is still waiting for verification");
            }
        }
        // Every item is checked before anything is saved.
        List<String> priorities = new ArrayList<>();
        List<Map<String, Object>> itemRows = new ArrayList<>();
        Set<String> seen = new java.util.HashSet<>();
        for (NeedItem it : items) {
            if (it == null || it.itemCode() == null || it.quantity() == null) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Each item needs a quantity");
            }
            if (it.quantity() <= 0 || it.quantity() > 100000) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Quantity must be between 1 and 100000");
            }
            String priority = it.priority() == null ? "MEDIUM" : it.priority().toUpperCase();
            if (!PRIORITIES.contains(priority)) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Priority must be HIGH, MEDIUM or LOW");
            }
            checkOptionalCount(it.stockOnHand(), "Stock on hand");
            List<Map<String, Object>> item = jdbc.sql("SELECT accepted, name, unit FROM item WHERE code = ?")
                    .param(it.itemCode()).query().listOfRows();
            if (item.isEmpty()) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Unknown item");
            }
            if (!Boolean.TRUE.equals(item.get(0).get("accepted"))) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "This item is not accepted at camps");
            }
            if (!seen.add(it.itemCode())) {
                throw new ApiException(HttpStatus.BAD_REQUEST, item.get(0).get("name")
                        + " is in the list twice. Please give one quantity for each item.");
            }
            priorities.add(priority);
            itemRows.add(item.get(0));
        }

        List<Long> ids = new ArrayList<>();
        Long batchId = null;
        StringBuilder what = new StringBuilder();
        boolean urgent = false;
        for (int k = 0; k < items.size(); k++) {
            NeedItem it = items.get(k);
            Long id = jdbc.sql("INSERT INTO need (camp_id, item_code, quantity, priority, status, note, posted_by,"
                            + " people_affected, stock_on_hand, batch_id)"
                            + " VALUES (?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?) RETURNING id")
                    .param(campId).param(it.itemCode()).param(it.quantity()).param(priorities.get(k))
                    .param(note).param(user.id()).param(peopleAffected).param(it.stockOnHand()).param(batchId)
                    .query(Long.class).single();
            if (k == 0 && items.size() > 1) {
                // Needs posted together share the number of the first one, so their shared proof photo is not
                // mistaken for a photo that was used twice.
                batchId = id;
                jdbc.sql("UPDATE need SET batch_id = ? WHERE id = ?").param(batchId).param(id).update();
            }
            if (proof != null) {
                files.save(FileService.NEED_PROOF, id, proof, user.id());
            }
            audit.log(user.username(), "NEED_POSTED", "need " + id + ": " + it.quantity() + " " + it.itemCode());
            what.append(k > 0 ? ", " : "").append(it.quantity()).append(' ').append(itemRows.get(k).get("unit"))
                    .append(" of ").append(itemRows.get(k).get("name"));
            urgent = urgent || priorities.get(k).equals("HIGH");
            ids.add(id);
        }
        // Coordinators are told at once. A high-priority need opens a pop-up on their screen.
        String start = ids.size() == 1 ? (urgent ? "Urgent need" : "New need")
                : ids.size() + " needs" + (urgent ? " (some urgent)" : "");
        notifications.toRole("COORDINATOR", urgent ? "URGENT" : "REVIEW",
                start + " waiting for verification: " + what + " at " + camp.get(0).get("name"), "verify");
        List<NeedView> out = new ArrayList<>();
        for (Long id : ids) {
            out.add(get(id));
        }
        return out;
    }

    private static void checkOptionalCount(Integer value, String label) {
        if (value != null && (value < 0 || value > 1000000)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, label + " must be between 0 and 1000000");
        }
    }

    /**
     * Verification is a recorded review, not a single click. To approve, the coordinator must say how the need
     * was verified, complete the checklist, and may correct the quantity or priority. To reject, a reason is
     * required. Maker-checker: the person who posted a need cannot verify it (an admin can).
     */
    @Transactional
    public NeedView verify(CurrentUser user, Long id, VerifyRequest req) {
        if (req == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Verification details are required");
        }
        List<Map<String, Object>> rows = jdbc.sql("SELECT n.posted_by, n.quantity, n.priority, n.camp_id,"
                        + " c.status AS camp_status, c.name AS camp_name, i.name AS item_name, i.unit,"
                        + " EXISTS (SELECT 1 FROM stored_file f WHERE f.kind = 'NEED_PROOF' AND f.ref_id = n.id)"
                        + " AS has_proof FROM need n JOIN camp c ON c.id = n.camp_id"
                        + " JOIN item i ON i.code = n.item_code"
                        + " WHERE n.id = ? AND n.status = 'PENDING' FOR UPDATE OF n")
                .param(id).query().listOfRows();
        if (rows.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "No pending need with this number");
        }
        Map<String, Object> row = rows.get(0);
        Number poster = (Number) row.get("posted_by");
        if (poster != null && poster.longValue() == user.id().longValue() && !user.hasAnyRole("ADMIN")) {
            throw new ApiException(HttpStatus.FORBIDDEN,
                    "A need must be verified by someone other than the person who posted it");
        }

        if (Boolean.FALSE.equals(req.approve())) {
            String reason = req.reason() == null ? "" : req.reason().trim();
            if (reason.length() < 5) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Please give a reason for rejecting this need");
            }
            jdbc.sql("UPDATE need SET status = 'REJECTED', verified_by = ?, verified_at = now(),"
                            + " reject_reason = ? WHERE id = ?")
                    .param(user.id()).param(reason).param(id).update();
            audit.log(user.username(), "NEED_REJECTED", "need " + id + ": " + reason);
            if (poster != null) {
                notifications.toUser(poster.longValue(), "NEED", "Your request for " + row.get("item_name") + " at "
                        + row.get("camp_name") + " was sent back: " + reason, "post-need");
            }
            return get(id);
        }

        String method = req.method() == null ? "" : req.method().trim().toUpperCase();
        if (!METHODS.contains(method)) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Choose how you verified this need: phone call, site visit, photo evidence or camp records");
        }
        if (!Boolean.TRUE.equals(req.contactedCamp()) || !Boolean.TRUE.equals(req.stockChecked())
                || !Boolean.TRUE.equals(req.quantityConfirmed())) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Please complete the verification checklist before approving");
        }
        if (Boolean.TRUE.equals(row.get("has_proof")) && !Boolean.TRUE.equals(req.proofChecked())) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Please open the proof photo and tick it on the checklist before approving");
        }
        boolean newCamp = "PENDING".equals(row.get("camp_status"));
        if (newCamp && !Boolean.TRUE.equals(req.locationConfirmed())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please confirm the new camp location on the map");
        }
        int requested = ((Number) row.get("quantity")).intValue();
        int approved = req.quantity() == null ? requested : req.quantity();
        if (approved <= 0 || approved > 100000) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Approved quantity must be between 1 and 100000");
        }
        String priority = req.priority() == null ? String.valueOf(row.get("priority"))
                : req.priority().trim().toUpperCase();
        if (!PRIORITIES.contains(priority)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Priority must be HIGH, MEDIUM or LOW");
        }
        String note = req.note() == null ? "" : req.note().trim();
        jdbc.sql("UPDATE need SET status = 'VERIFIED', verified_by = ?, verified_at = now(), verify_method = ?,"
                        + " verify_note = ?, requested_quantity = ?, quantity = ?, priority = ? WHERE id = ?")
                .param(user.id()).param(method).param(note).param(requested).param(approved).param(priority)
                .param(id).update();
        if (newCamp) {
            jdbc.sql("UPDATE camp SET status = 'VERIFIED' WHERE id = ?")
                    .param(((Number) row.get("camp_id")).longValue()).update();
            audit.log(user.username(), "CAMP_VERIFIED", "camp " + row.get("camp_id"));
        }
        audit.log(user.username(), "NEED_VERIFIED", "need " + id + " by " + method
                + (approved != requested ? ", quantity corrected " + requested + " -> " + approved : ""));
        if (poster != null) {
            notifications.toUser(poster.longValue(), "NEED", "Your request is verified and now on the live board: "
                    + approved + " " + row.get("unit") + " of " + row.get("item_name") + " at "
                    + row.get("camp_name")
                    + (approved != requested ? " (quantity corrected from " + requested + ")" : "") + ".", "board");
        }
        return get(id);
    }

    public NeedView get(Long id) {
        return jdbc.sql(NEED_SELECT + "WHERE n.id = ?").param(id).query(NeedView.class).single();
    }

    public List<NeedView> byStatus(String status) {
        return jdbc.sql(NEED_SELECT + "WHERE n.status = ? ORDER BY n.id DESC LIMIT 100").param(status)
                .query(NeedView.class).list();
    }

    /** What one person posted, newest first, so a volunteer can follow each request. */
    public List<NeedView> postedBy(CurrentUser user) {
        return jdbc.sql(NEED_SELECT + "WHERE n.posted_by = ? ORDER BY n.id DESC LIMIT 50").param(user.id())
                .query(NeedView.class).list();
    }

    /** Pending needs with the automatic checks: urgent first, then the one waiting longest. */
    public List<ReviewView> pendingReviews() {
        List<NeedView> pending = jdbc.sql(NEED_SELECT + "WHERE n.status = 'PENDING' ORDER BY " + PRIORITY_ORDER
                + ", n.id LIMIT 100").query(NeedView.class).list();
        List<ReviewView> out = new ArrayList<>();
        for (NeedView n : pending) {
            out.add(new ReviewView(n, checksFor(n)));
        }
        return out;
    }

    /** The proof photo of a need: for the people who review needs and for the person who posted it. */
    public Map<String, Object> proof(CurrentUser user, Long needId) {
        if (!user.hasAnyRole("COORDINATOR", "ADMIN")) {
            Integer own = jdbc.sql("SELECT count(*) FROM need WHERE id = ? AND posted_by = ?")
                    .param(needId).param(user.id()).query(Integer.class).single();
            if (own == 0) {
                throw new ApiException(HttpStatus.FORBIDDEN, "You are not allowed to see this photo");
            }
        }
        return files.load(FileService.NEED_PROOF, needId);
    }

    private List<CheckView> checksFor(NeedView n) {
        List<CheckView> checks = new ArrayList<>();
        if (Boolean.TRUE.equals(n.hasProof())) {
            Long other = files.sameProofElsewhere(n.id());
            if (other != null) {
                checks.add(new CheckView("warn", "The same proof photo was also used for need number " + other
                        + ". Ask for a fresh photo if this is not the same request."));
            } else {
                checks.add(new CheckView("info", "A proof photo is attached. Open it and compare it with the"
                        + " request."));
            }
        } else {
            checks.add(new CheckView("warn", "No proof photo is attached to this request."));
        }
        if ("PENDING".equals(n.campStatus())) {
            checks.add(new CheckView("warn",
                    "New camp location added by the volunteer. Confirm it on the map before approving."));
        } else {
            checks.add(new CheckView("ok", "Camp location is already verified."));
        }

        Integer alreadyOpen = jdbc.sql("SELECT COALESCE(SUM(quantity - allocated), 0) FROM need"
                        + " WHERE camp_id = ? AND item_code = ? AND status = 'VERIFIED' AND quantity > allocated"
                        + " AND id <> ?")
                .param(n.campId()).param(n.itemCode()).param(n.id()).query(Integer.class).single();
        if (alreadyOpen != null && alreadyOpen > 0) {
            checks.add(new CheckView("warn", "Possible duplicate: this camp already has " + alreadyOpen + " "
                    + n.unit() + " of " + n.itemName() + " open on the board."));
        } else {
            checks.add(new CheckView("ok", "No other open need for this item at this camp."));
        }

        int people = n.campPeople() == null ? 0 : n.campPeople();
        Double perPerson = jdbc.sql("SELECT guide_per_person FROM item WHERE code = ?").param(n.itemCode())
                .query(Double.class).single();
        if (people <= 0) {
            checks.add(new CheckView("warn",
                    "Camp headcount is not recorded. Ask the camp in-charge how many people are staying."));
        } else if (perPerson != null && perPerson > 0) {
            long guide = (long) Math.ceil(people * perPerson);
            if (n.quantity() > 2 * guide) {
                checks.add(new CheckView("warn", "Requested " + n.quantity() + " " + n.unit()
                        + " is well above the planning guide of about " + guide + " for " + people + " people."));
            } else {
                checks.add(new CheckView("ok", "Quantity is within the planning guide (about " + guide + " "
                        + n.unit() + " for " + people + " people)."));
            }
        }

        if (n.stockOnHand() == null) {
            checks.add(new CheckView("info", "Stock on hand was not reported. Ask about it during the call."));
        } else if (n.stockOnHand() >= n.quantity()) {
            checks.add(new CheckView("warn", "Camp reports " + n.stockOnHand() + " " + n.unit()
                    + " already in stock, which covers this request."));
        } else {
            checks.add(new CheckView("ok", "Camp reports " + n.stockOnHand() + " " + n.unit() + " in stock."));
        }

        if (n.peopleAffected() != null && people > 0 && n.peopleAffected() > people) {
            checks.add(new CheckView("warn", "Request says it is for " + n.peopleAffected()
                    + " people, but the camp headcount is " + people + "."));
        }
        return checks;
    }

    /** Open verified needs with distance from the donor (PostGIS): highest priority first, then nearest. */
    public List<OpenNeedView> openNear(double lat, double lon) {
        return jdbc.sql("SELECT n.id, n.camp_id, c.name AS camp_name, c.district, c.address AS camp_address,"
                        + " c.lat AS camp_lat, c.lon AS camp_lon, n.item_code, i.name AS item_name, i.unit,"
                        + " (n.quantity - n.allocated) AS remaining, n.quantity, n.priority,"
                        + " ROUND((ST_DistanceSphere(ST_SetSRID(ST_MakePoint(c.lon, c.lat), 4326),"
                        + " ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)) / 1000.0)::numeric, 1)::float8 AS distance_km"
                        + " FROM need n JOIN camp c ON c.id = n.camp_id JOIN item i ON i.code = n.item_code"
                        + " WHERE n.status = 'VERIFIED' AND n.quantity > n.allocated"
                        + " ORDER BY " + PRIORITY_ORDER + ", distance_km, i.name")
                .param("lon", lon).param("lat", lat)
                .query(OpenNeedView.class).list();
    }

    /** Verified needs for the live board: unmet first, highest priority first. */
    public List<NeedView> board() {
        return jdbc.sql(NEED_SELECT + "WHERE n.status = 'VERIFIED'"
                        + " ORDER BY (n.allocated >= n.quantity), " + PRIORITY_ORDER + ", c.name, i.name")
                .query(NeedView.class).list();
    }

    /** Spatial summary for the board: open needs and units still missing in each district. */
    public List<Map<String, Object>> districts() {
        return jdbc.sql("SELECT c.district, count(*) FILTER (WHERE n.quantity > n.allocated)::int AS \"openNeeds\","
                        + " COALESCE(SUM(n.quantity - n.allocated), 0)::int AS \"unitsMissing\","
                        + " count(*) FILTER (WHERE n.quantity > n.allocated AND n.priority = 'HIGH')::int"
                        + " AS \"urgent\", count(*)::int AS \"needs\""
                        + " FROM need n JOIN camp c ON c.id = n.camp_id WHERE n.status = 'VERIFIED'"
                        + " GROUP BY c.district ORDER BY \"urgent\" DESC, \"unitsMissing\" DESC")
                .query().listOfRows();
    }

    /** Deliveries on the way, for the animated routes on the map. Donor position is rounded to about 1 km. */
    public List<Map<String, Object>> routes() {
        return jdbc.sql("SELECT ROUND(o.donor_lat::numeric, 2)::float8 AS \"fromLat\","
                        + " ROUND(o.donor_lon::numeric, 2)::float8 AS \"fromLon\", c.lat AS \"toLat\","
                        + " c.lon AS \"toLon\", c.id AS \"campId\""
                        + " FROM allocation a JOIN offer_line l ON l.id = a.offer_line_id"
                        + " JOIN offer o ON o.id = l.offer_id JOIN need n ON n.id = a.need_id"
                        + " JOIN camp c ON c.id = n.camp_id WHERE a.status = 'SCHEDULED'"
                        + " ORDER BY a.id DESC LIMIT 40")
                .query().listOfRows();
    }

    /** Latest activity for the live ticker. No donor names are shown. */
    public List<Map<String, Object>> feed() {
        return jdbc.sql("SELECT e.kind, e.text, to_char(e.happened, 'HH24:MI') AS \"at\" FROM ("
                        + " SELECT a.created_at AS happened, 'MATCH' AS kind, a.quantity || ' ' || i.unit || ' of '"
                        + " || i.name || ' on the way to ' || c.name AS text"
                        + " FROM allocation a JOIN need n ON n.id = a.need_id JOIN camp c ON c.id = n.camp_id"
                        + " JOIN item i ON i.code = n.item_code"
                        + " UNION ALL"
                        + " SELECT a.delivered_at, 'DELIVERED', a.quantity || ' ' || i.unit || ' of ' || i.name"
                        + " || ' received at ' || c.name"
                        + " FROM allocation a JOIN need n ON n.id = a.need_id JOIN camp c ON c.id = n.camp_id"
                        + " JOIN item i ON i.code = n.item_code"
                        + " WHERE a.status = 'DELIVERED' AND a.delivered_at IS NOT NULL"
                        + " UNION ALL"
                        + " SELECT n.verified_at, 'NEED', c.name || ' needs ' || n.quantity || ' ' || i.unit"
                        + " || ' of ' || i.name"
                        + " FROM need n JOIN camp c ON c.id = n.camp_id JOIN item i ON i.code = n.item_code"
                        + " WHERE n.status = 'VERIFIED' AND n.verified_at IS NOT NULL"
                        + ") e ORDER BY e.happened DESC LIMIT 14")
                .query().listOfRows();
    }
}
