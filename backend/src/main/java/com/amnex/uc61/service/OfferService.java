package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.web.ApiException;
import com.amnex.uc61.web.Dto.AllocationView;
import com.amnex.uc61.web.Dto.DeliveryView;
import com.amnex.uc61.web.Dto.LineView;
import com.amnex.uc61.web.Dto.OfferItem;
import com.amnex.uc61.web.Dto.OfferRequest;
import com.amnex.uc61.web.Dto.OfferView;
import com.amnex.uc61.web.Dto.OpenNeedView;
import com.amnex.uc61.web.Dto.ProposalView;
import com.amnex.uc61.web.Dto.StandbyView;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Matching (FR-003), delivery slots and pickup (FR-004), near matches, redirect messages and deliveries.
 *
 * An offer goes through these steps (OfferIntake calls them in order):
 *  1. planExact  open verified needs for the offered items, with distance (PostGIS), and the matcher's plan
 *                (OR-Tools in the AI service). Nothing is locked while the matcher works.
 *  2. save       one short transaction with database work only: the camps are locked, each planned quantity is
 *                checked again against what the need still has open, and gets a delivery slot or a pickup.
 *                No need is ever over-filled.
 *  3. planNear / saveNear  what is left over is offered as a near match to needs for a similar item
 *                (sweaters / warm clothes). A near match is only a proposal for a coordinator to decide.
 *  4. finish     items no camp can use get a polite message with what is needed instead; messages are sent.
 *
 * Many donors at the same time: nothing outside the database is called while rows are locked, and rows are
 * always locked in the same order (camps by number, then needs by number), so offers cannot block each other.
 */
@Service
public class OfferService {
    private static final Logger log = LoggerFactory.getLogger(OfferService.class);
    private static final String DISTANCE_KM = " ST_DistanceSphere(ST_SetSRID(ST_MakePoint(c.lon, c.lat), 4326),"
            + " ST_SetSRID(ST_MakePoint(:lon, :lat), 4326)) / 1000.0 AS \"distanceKm\"";

    /** The time windows a donor can ask for a pickup in. */
    public static final List<String> PICKUP_WINDOWS = List.of("09:00-12:00", "12:00-15:00", "15:00-18:00",
            "18:00-21:00");
    private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");
    private static final String PICKUP_WHEN = " CASE WHEN o.pickup_date IS NULL THEN NULL ELSE"
            + " to_char(o.pickup_date, 'DD Mon YYYY') || ', ' || replace(o.pickup_window, '-', ' to ') END"
            + " AS pickup_when";
    /** Standby stock rows as the screens show them. An ASKED row also says which camp needs the item now. */
    public static final String STANDBY_SELECT =
            "SELECT s.id, l.offer_id, s.item_code, i.name AS item_name, i.unit, s.quantity, s.status, s.area_name,"
            + " to_char(s.created_at, 'DD Mon HH24:MI') AS created_at, u.display_name AS donor_name, s.need_id,"
            + " c.name AS camp_name, c.address AS camp_address,"
            + " CASE WHEN n.id IS NULL THEN NULL ELSE GREATEST(n.quantity - n.allocated, 0) END AS need_remaining,"
            + " n.priority, CASE WHEN c.id IS NULL THEN NULL ELSE ROUND((ST_DistanceSphere("
            + "ST_SetSRID(ST_MakePoint(c.lon, c.lat), 4326), ST_SetSRID(ST_MakePoint(s.lon, s.lat), 4326))"
            + " / 1000.0)::numeric, 1)::float8 END AS distance_km,"
            + " to_char(s.asked_at, 'DD Mon HH24:MI') AS asked_at, o.delivery_mode"
            + " FROM standby s JOIN offer_line l ON l.id = s.offer_line_id JOIN offer o ON o.id = l.offer_id"
            + " JOIN item i ON i.code = s.item_code JOIN app_user u ON u.id = s.donor_id"
            + " LEFT JOIN need n ON n.id = s.need_id AND s.status = 'ASKED'"
            + " LEFT JOIN camp c ON c.id = n.camp_id ";

    private final JdbcClient jdbc;
    private final AiClient ai;
    private final SlotService slots;
    private final AuditService audit;
    private final NeedService needService;
    private final SettingsService settings;
    private final NotificationService notifications;
    private final FileService files;
    private final TransportService transport;

    public OfferService(JdbcClient jdbc, AiClient ai, SlotService slots, AuditService audit,
                        NeedService needService, SettingsService settings, NotificationService notifications,
                        FileService files, TransportService transport) {
        this.jdbc = jdbc;
        this.ai = ai;
        this.slots = slots;
        this.audit = audit;
        this.needService = needService;
        this.settings = settings;
        this.notifications = notifications;
        this.files = files;
        this.transport = transport;
    }

    /** Checked before the offer is read, so a donor is not asked to wait for nothing. */
    public void checkDeliveryChoice(CurrentUser user, OfferRequest req) {
        if (!"PICKUP".equalsIgnoreCase(req.deliveryMode())) {
            return;
        }
        if (!settings.flag("pickup")) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Pickup is not available at the moment. Please choose to deliver the items yourself.");
        }
        if (clean(req.pickupAddress(), 200).length() < 8) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please give the full address for the pickup");
        }
        if (pickupPhone(user, req).isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please give a phone number for the pickup");
        }
        pickupDay(req.pickupDate(), req.pickupWindow(), LocalDateTime.now(INDIA));
    }

    /**
     * The day the donor asked for the pickup, or null when none was given. The day must be today or within the
     * next 14 days, the time must be one of the pickup windows, and a window that has ended today is refused.
     */
    public static LocalDate pickupDay(String dateRaw, String windowRaw, LocalDateTime now) {
        String date = dateRaw == null ? "" : dateRaw.trim();
        String window = windowRaw == null ? "" : windowRaw.trim();
        if (date.isEmpty() && window.isEmpty()) {
            return null;
        }
        LocalDate day;
        try {
            day = LocalDate.parse(date);
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose the day for the pickup");
        }
        if (!PICKUP_WINDOWS.contains(window)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose the time for the pickup");
        }
        if (day.isBefore(now.toLocalDate()) || day.isAfter(now.toLocalDate().plusDays(14))) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "The pickup day must be today or within the next two weeks");
        }
        int endHour = Integer.parseInt(window.substring(6, 8));
        if (day.equals(now.toLocalDate()) && now.getHour() >= endHour) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "That time has already passed today. Please choose a later time or another day.");
        }
        return day;
    }

    private static String pickupPhone(CurrentUser user, OfferRequest req) {
        String given = clean(req.pickupPhone(), 20);
        return given.isEmpty() ? clean(user.phone(), 20) : given;
    }

    /**
     * What the matcher proposes: the needs it looked at and who gets how much. It is worked out before anything
     * is locked, and checked again under the lock when it is saved.
     */
    public record Plan(List<Map<String, Object>> needs, List<Map<String, Object>> allocations, List<Long> lineIds) {
        static final Plan EMPTY = new Plan(List.of(), List.of(), List.of());
    }

    /**
     * The items and quantities a donor confirmed on the screen (after a photo was read, or picked from the
     * list), in the same shape as the AI service's answer. Every item must be in the item list.
     */
    public Map<String, Object> confirmedLines(List<OfferItem> items, String method) {
        if (items.size() > 10) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please offer at most 10 different items at a time");
        }
        Map<String, Integer> merged = new LinkedHashMap<>();
        for (OfferItem item : items) {
            if (item == null || item.itemCode() == null || item.quantity() == null) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Each item needs a quantity");
            }
            if (item.quantity() <= 0 || item.quantity() > 100000) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Each quantity must be between 1 and 100000");
            }
            merged.merge(item.itemCode().trim().toUpperCase(), item.quantity(), Integer::sum);
        }
        Integer known = jdbc.sql("SELECT count(*) FROM item WHERE code IN (:codes)")
                .param("codes", new ArrayList<>(merged.keySet())).query(Integer.class).single();
        if (known != merged.size()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "One of the items is not in the item list");
        }
        List<Map<String, Object>> lines = new ArrayList<>();
        for (Map.Entry<String, Integer> e : merged.entrySet()) {
            Map<String, Object> line = new LinkedHashMap<>();
            line.put("itemCode", e.getKey());
            line.put("quantity", Math.min(100000, e.getValue()));
            line.put("quantityEstimated", false);
            lines.add(line);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("language", "en");
        result.put("method", method);
        result.put("lines", lines);
        return result;
    }

    /**
     * What the screen shows before the donor confirms: each recognised item with its name, unit, quantity,
     * whether camps accept it, and how much of it camps need right now. Nothing is saved.
     */
    public List<Map<String, Object>> describe(List<Map<String, Object>> known) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> line : known) {
            Map<String, Object> row = jdbc.sql("SELECT i.name, i.unit,"
                            + " COALESCE((SELECT SUM(n.quantity - n.allocated) FROM need n WHERE n.item_code = i.code"
                            + " AND n.status = 'VERIFIED' AND n.quantity > n.allocated), 0)::int AS needed,"
                            + " (SELECT count(DISTINCT n.camp_id) FROM need n WHERE n.item_code = i.code"
                            + " AND n.status = 'VERIFIED' AND n.quantity > n.allocated)::int AS camps"
                            + " FROM item i WHERE i.code = ?")
                    .param(line.get("itemCode")).query().singleRow();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("itemCode", line.get("itemCode"));
            m.put("itemName", row.get("name"));
            m.put("unit", row.get("unit"));
            m.put("quantity", line.get("quantity"));
            m.put("quantityEstimated", line.get("estimated"));
            m.put("accepted", line.get("accepted"));
            m.put("neededNow", row.get("needed"));
            m.put("camps", row.get("camps"));
            out.add(m);
        }
        return out;
    }

    /** A short description of confirmed items, kept as the offer's text when the donor typed nothing. */
    public String summary(List<Map<String, Object>> known) {
        StringBuilder b = new StringBuilder();
        for (Map<String, Object> d : describe(known)) {
            b.append(b.length() > 0 ? ", " : "").append(d.get("quantity")).append(' ').append(d.get("unit"))
                    .append(" of ").append(d.get("itemName"));
        }
        return b.toString();
    }

    /**
     * The recognised lines that exist in the item list. The item list in the database decides whether an item is
     * accepted, not the AI reply; unknown codes are dropped and quantities are kept in a sane range.
     */
    @SuppressWarnings("unchecked")
    public List<Map<String, Object>> knownLines(Map<String, Object> result) {
        Object value = result.get("lines");
        List<Map<String, Object>> raw = value instanceof List<?> ? (List<Map<String, Object>>) value : List.of();
        if (raw.isEmpty()) {
            return List.of();
        }
        List<String> codes = raw.stream().map(l -> String.valueOf(l.get("itemCode"))).distinct().toList();
        Map<String, Boolean> accepted = new HashMap<>();
        for (Map<String, Object> r : jdbc.sql("SELECT code, accepted FROM item WHERE code IN (:codes)")
                .param("codes", codes).query().listOfRows()) {
            accepted.put((String) r.get("code"), (Boolean) r.get("accepted"));
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> l : raw) {
            String code = String.valueOf(l.get("itemCode"));
            if (!accepted.containsKey(code) || out.stream().anyMatch(o -> code.equals(o.get("itemCode")))
                    || out.size() >= 10) {
                continue;
            }
            int qty = l.get("quantity") instanceof Number n ? n.intValue() : 1;
            Map<String, Object> m = matchLine(out.size(), code, Math.max(1, Math.min(100000, qty)));
            m.put("accepted", accepted.get(code));
            m.put("estimated", Boolean.TRUE.equals(l.get("quantityEstimated")));
            out.add(m);
        }
        return out;
    }

    private static boolean isCorporate(CurrentUser user, OfferRequest req) {
        return Boolean.TRUE.equals(req.corporate())
                && (Boolean.TRUE.equals(user.isCorporate()) || user.hasAnyRole("ADMIN"));
    }

    /** Step 1-2 (nothing is locked, no transaction): open needs for the offered items and the matcher's plan. */
    public Plan planExact(CurrentUser user, OfferRequest req, List<Map<String, Object>> lines) {
        List<Map<String, Object>> toMatch = lines.stream().filter(l -> Boolean.TRUE.equals(l.get("accepted")))
                .map(l -> matchLine((Integer) l.get("index"), (String) l.get("itemCode"), (Integer) l.get("quantity")))
                .toList();
        if (toMatch.isEmpty()) {
            return Plan.EMPTY;
        }
        List<String> codes = toMatch.stream().map(m -> (String) m.get("itemCode")).distinct().toList();
        List<Map<String, Object>> needs = openNeeds(codes, req.lat(), req.lon(), false, "PICKUP".equalsIgnoreCase(req.deliveryMode()));
        if (req.targetNeedId() != null) {
            // Donor chose a specific camp's need: that item goes only to that need, wherever the donor is.
            String targetItem = needs.stream()
                    .filter(n -> req.targetNeedId().equals(((Number) n.get("needId")).longValue()))
                    .map(n -> (String) n.get("itemCode")).findFirst().orElse(null);
            if (targetItem == null) throw new ApiException(HttpStatus.CONFLICT,"This camp requirement is no longer open. Choose another verified need.");
            if (targetItem != null) {
                needs = needs.stream().filter(n -> !targetItem.equals(n.get("itemCode"))
                        || req.targetNeedId().equals(((Number) n.get("needId")).longValue())).toList();
            }
        }
        if (needs.isEmpty()) {
            return Plan.EMPTY;
        }
        return new Plan(needs, plan(toMatch, needs, req.lat(), req.lon(), isCorporate(user, req)), List.of());
    }

    /** Preview near matches without creating an offer or reserving stock. */
    public Plan planNearPreview(CurrentUser user, OfferRequest req, List<Map<String,Object>> known, Plan exact) {
        if(!settings.flag("nearMatch") || req.targetNeedId()!=null) return Plan.EMPTY;
        Map<Integer,Integer> used=new HashMap<>();
        Map<Long,Integer> usedNeeds=new HashMap<>();
        for(Map<String,Object> a:exact.allocations()){
            int q=((Number)a.get("quantity")).intValue();
            used.merge(((Number)a.get("lineIndex")).intValue(),q,Integer::sum);
            usedNeeds.merge(((Number)a.get("needId")).longValue(),q,Integer::sum);
        }
        List<Map<String,Object>> left=new ArrayList<>();
        for(Map<String,Object> l:known){
            int idx=((Number)l.get("index")).intValue();
            int q=((Number)l.get("quantity")).intValue()-used.getOrDefault(idx,0);
            if(Boolean.TRUE.equals(l.get("accepted")) && q>0)left.add(matchLine(idx,(String)l.get("itemCode"),q));
        }
        if(left.isEmpty())return Plan.EMPTY;
        List<String> codes=left.stream().map(l->(String)l.get("itemCode")).distinct().toList();
        List<Map<String,Object>> needs=openNeeds(codes,req.lat(),req.lon(),true,"PICKUP".equalsIgnoreCase(req.deliveryMode()));
        for(Map<String,Object> n:needs)n.put("remaining",Math.max(0,((Number)n.get("remaining")).intValue()-usedNeeds.getOrDefault(((Number)n.get("needId")).longValue(),0)));
        needs=needs.stream().filter(n->((Number)n.get("remaining")).intValue()>0).toList();
        if(needs.isEmpty())return Plan.EMPTY;
        return new Plan(needs,plan(left,needs,req.lat(),req.lon(),isCorporate(user,req)),List.of());
    }

    /** Open verified needs for these items (or, for near matches, needs these items may stand in for). */
    private List<Map<String, Object>> openNeeds(List<String> codes, double lat, double lon, boolean substitutes, boolean pickup) {
        List<Map<String, Object>> candidates = jdbc.sql("SELECT n.id AS \"needId\", n.camp_id AS \"campId\", c.name AS \"campName\", c.address AS \"campAddress\", (SELECT name FROM item WHERE code=n.item_code) AS \"neededItemName\","
                        + (substitutes ? " s.offer_item" : " n.item_code") + " AS \"itemCode\","
                        + " (n.quantity - n.allocated) AS remaining, n.priority, n.quantity AS \"requiredQuantity\", n.stock_on_hand AS \"stockOnHand\", c.lat, c.lon," + DISTANCE_KM
                        + " FROM need n JOIN camp c ON c.id = n.camp_id"
                        + (substitutes ? " JOIN item_substitute s ON s.need_item = n.item_code" : "")
                        + " WHERE c.status = 'VERIFIED' AND n.status = 'VERIFIED' AND n.quantity > n.allocated AND "
                        + (substitutes ? "s.offer_item" : "n.item_code") + " IN (:codes)")
                .param("lon", lon).param("lat", lat).param("codes", codes)
                .query().listOfRows();
        Map<Long,Integer> available = new HashMap<>();
        for (Map<String,Object> n : candidates) {
            int quantity = Math.max(1,((Number)n.get("requiredQuantity")).intValue());
            int remaining = ((Number)n.get("remaining")).intValue();
            Number stock = (Number)n.get("stockOnHand");
            int slots = pickup ? available.computeIfAbsent(((Number)n.get("campId")).longValue(), this::pickupCapacity) : 0;
            int shortage = (int)Math.round(1000.0 * remaining / quantity);
            int stockBonus = stock == null ? 0 : (int)Math.round(500.0 * quantity / (quantity + Math.max(0, stock.doubleValue())));
            int transportBonus = pickup ? Math.min(500, slots * 50) : 0;
            n.put("rankBonus", shortage + stockBonus + transportBonus);
        }
        return candidates;
    }

    /** Estimated job slots of active partners serving a camp. A planning signal, not a reservation or a payload limit. */
    private int pickupCapacity(long campId) {
        return jdbc.sql("SELECT COALESCE(sum(GREATEST(0,p.max_open_jobs-(SELECT count(*) FROM allocation a WHERE a.partner_id=p.id AND a.status='SCHEDULED'))),0)::int"
                + " FROM transport_partner p JOIN camp c ON c.id=? WHERE p.active AND EXISTS (SELECT 1 FROM app_user u WHERE u.partner_id=p.id AND u.role='TRANSPORT' AND u.active AND u.approval='APPROVED') AND (p.districts='ALL' OR p.districts ILIKE '%' || c.district || '%')")
                .param(campId).query(Integer.class).single();
    }

    /**
     * Step 3-4 (one short transaction, database work only): saves the offer and its lines, locks the camps that
     * have an open need for the offered items, and gives each planned quantity only as far as the need is still
     * open at that moment. If another donor was quicker, what could not be placed is offered to the other open
     * needs for the same item, most urgent and nearest first.
     */
    @Transactional
    public Long save(CurrentUser user, OfferRequest req, String channel, String text, String language,
                     String method, List<Map<String, Object>> lines, PhotoCheck.Photo photo, Plan plan) {
        return saveInternal(user,req,channel,text,language,method,lines,photo,plan,false);
    }

    /** Save exactly the reviewed plan. No silent reallocation and no partial save if capacity changes. */
    @Transactional
    public Long saveConfirmed(CurrentUser user, OfferRequest req, String channel, String text, String language,
                     String method, List<Map<String,Object>> lines, PhotoCheck.Photo photo, Plan exact, Plan near) {
        checkDeliveryChoice(user,req);
        List<Map<String,Object>> all=new ArrayList<>(exact.needs());all.addAll(near.needs());
        if(!all.isEmpty())lockCamps(all);
        Long id=saveInternal(user,req,channel,text,language,method,lines,photo,exact,true);
        if(!near.allocations().isEmpty()){
            List<Long> ids=jdbc.sql("SELECT id FROM offer_line WHERE offer_id=? ORDER BY id").param(id).query(Long.class).list();
            saveNearInternal(id,new Plan(near.needs(),near.allocations(),ids),true);
        }
        return id;
    }
    private static ApiException stalePlan() {return new ApiException(HttpStatus.CONFLICT,"Camp requirements changed. Nothing was saved. Please find matches again and review the updated summary.");}

    private Long saveInternal(CurrentUser user, OfferRequest req, String channel, String text, String language,
                     String method, List<Map<String,Object>> lines, PhotoCheck.Photo photo, Plan plan, boolean strict) {
        boolean corporate = isCorporate(user, req);
        boolean pickup = "PICKUP".equalsIgnoreCase(req.deliveryMode());
        LocalDate pickupDay = pickup ? pickupDay(req.pickupDate(), req.pickupWindow(), LocalDateTime.now(INDIA))
                : null;
        Long offerId = jdbc.sql("INSERT INTO offer (donor_id, channel, language, raw_text, method, donor_lat,"
                        + " donor_lon, area_name, corporate, delivery_mode, pickup_address, pickup_phone,"
                        + " pickup_date, pickup_window)"
                        + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
                .param(user.id()).param(channel).param(language).param(text).param(method)
                .param(req.lat()).param(req.lon()).param(clean(req.areaName(), 80)).param(corporate)
                .param(pickup ? "PICKUP" : "SELF")
                .param(pickup ? clean(req.pickupAddress(), 200) : null)
                .param(pickup ? pickupPhone(user, req) : null)
                .param(pickupDay == null ? null : java.sql.Date.valueOf(pickupDay))
                .param(pickupDay == null ? null : req.pickupWindow().trim())
                .query(Long.class).single();
        if (photo != null) {
            files.save(FileService.OFFER_PHOTO, offerId, photo, user.id());
        }
        List<Long> lineIds = new ArrayList<>();
        Map<Integer, Integer> open = new HashMap<>();
        for (Map<String, Object> line : lines) {
            boolean accepted = Boolean.TRUE.equals(line.get("accepted"));
            lineIds.add(jdbc.sql("INSERT INTO offer_line (offer_id, item_code, quantity, quantity_estimated, status)"
                            + " VALUES (?, ?, ?, ?, ?) RETURNING id")
                    .param(offerId).param(line.get("itemCode")).param(line.get("quantity"))
                    .param(line.get("estimated")).param(accepted ? "PENDING" : "REDIRECTED")
                    .query(Long.class).single());
            if (accepted) {
                open.put((Integer) line.get("index"), (Integer) line.get("quantity"));
            }
        }

        if (!plan.allocations().isEmpty()) {
            lockCamps(plan.needs());
            boolean overtaken = false;
            for (Map<String, Object> a : plan.allocations()) {
                int index = ((Number) a.get("lineIndex")).intValue();
                int wanted = Math.min(((Number) a.get("quantity")).intValue(), open.getOrDefault(index, 0));
                int given = allocate(lineIdAt(lineIds, index), ((Number) a.get("needId")).longValue(), wanted, km(a),
                        false, pickup);
                if(strict && (given!=((Number)a.get("quantity")).intValue())) throw stalePlan();
                open.merge(index, -given, Integer::sum);
                overtaken = overtaken || given < wanted;
            }
            if (overtaken) {
                // Another donor filled a need between planning and saving: place the rest on what is still open.
                for (Map<String, Object> line : lines) {
                    int index = (Integer) line.get("index");
                    for (Map<String, Object> n : byUrgencyThenDistance(plan.needs(), (String) line.get("itemCode"))) {
                        if (open.getOrDefault(index, 0) <= 0) {
                            break;
                        }
                        int given = allocate(lineIds.get(index), ((Number) n.get("needId")).longValue(),
                                open.get(index), km(n), false, pickup);
                        open.merge(index, -given, Integer::sum);
                    }
                }
            }
        }
        for (Map<String, Object> line : lines) {
            if (Boolean.TRUE.equals(line.get("accepted"))) {
                recomputeLine(lineIds.get((Integer) line.get("index")));
            }
        }
        return offerId;
    }

    /**
     * Step 5a (nothing is locked): for what is left over, looks for needs a similar item may stand in for
     * (sweaters / warm clothes) and asks the matcher for a plan.
     */
    public Plan planNear(Long offerId) {
        if (!settings.flag("nearMatch")) {
            return Plan.EMPTY;
        }
        List<Map<String, Object>> left = jdbc.sql("SELECT l.id, l.item_code, l.quantity - l.matched_qty AS open"
                        + " FROM offer_line l JOIN item i ON i.code = l.item_code"
                        + " WHERE l.offer_id = ? AND i.accepted AND l.quantity > l.matched_qty ORDER BY l.id")
                .param(offerId).query().listOfRows();
        if (left.isEmpty()) {
            return Plan.EMPTY;
        }
        Map<String, Object> offer = jdbc.sql("SELECT donor_lat, donor_lon, corporate, delivery_mode FROM offer WHERE id = ?")
                .param(offerId).query().singleRow();
        double lat = ((Number) offer.get("donor_lat")).doubleValue();
        double lon = ((Number) offer.get("donor_lon")).doubleValue();
        List<Long> lineIds = new ArrayList<>();
        List<Map<String, Object>> lines = new ArrayList<>();
        for (Map<String, Object> l : left) {
            lines.add(matchLine(lineIds.size(), (String) l.get("item_code"), ((Number) l.get("open")).intValue()));
            lineIds.add(((Number) l.get("id")).longValue());
        }
        List<String> codes = lines.stream().map(m -> (String) m.get("itemCode")).distinct().toList();
        List<Map<String, Object>> needs = openNeeds(codes, lat, lon, true, "PICKUP".equals(offer.get("delivery_mode")));
        if (needs.isEmpty()) {
            return Plan.EMPTY;
        }
        return new Plan(needs, plan(lines, needs, lat, lon, Boolean.TRUE.equals(offer.get("corporate"))), lineIds);
    }

    /**
     * Step 5b (short transaction): saves the near matches as proposals. A proposal does not reserve the need;
     * a coordinator approves or declines it. Returns true if at least one proposal was saved.
     */
    @Transactional
    public boolean saveNear(Long offerId, Plan plan) {return saveNearInternal(offerId,plan,false);}

    private boolean saveNearInternal(Long offerId,Plan plan,boolean strict) {
        if (plan.allocations().isEmpty()) {
            return false;
        }
        boolean pickup = "PICKUP".equals(jdbc.sql("SELECT delivery_mode FROM offer WHERE id = ?").param(offerId)
                .query(String.class).single());
        Map<Long, Integer> open = new HashMap<>();
        for (Map<String, Object> l : jdbc.sql("SELECT id, quantity - matched_qty AS open FROM offer_line"
                + " WHERE offer_id = ? FOR UPDATE").param(offerId).query().listOfRows()) {
            open.put(((Number) l.get("id")).longValue(), ((Number) l.get("open")).intValue());
        }
        boolean any = false;
        TreeSet<Long> touched = new TreeSet<>();
        for (Map<String, Object> a : plan.allocations()) {
            Long lineId = lineIdAt(plan.lineIds(), ((Number) a.get("lineIndex")).intValue());
            if (lineId == null || !open.containsKey(lineId)) {
                if(strict)throw stalePlan();
                continue;
            }
            int given = allocate(lineId, ((Number) a.get("needId")).longValue(),
                    Math.min(((Number) a.get("quantity")).intValue(), open.get(lineId)), km(a), true, pickup);
            if(strict && given!=((Number)a.get("quantity")).intValue())throw stalePlan();
            open.merge(lineId, -given, Integer::sum);
            if (given > 0) {
                any = true;
                touched.add(lineId);
            }
        }
        for (Long lineId : touched) {
            recomputeLine(lineId);
        }
        return any;
    }

    /**
     * Step 6 (after everything is saved, nothing locked): the polite message for items no camp can use now, with
     * what is needed instead, then the messages to the donor and to coordinators.
     */
    public void finish(CurrentUser user, Long offerId, String channel, boolean anyProposal) {
        Map<String, Object> offer = jdbc.sql("SELECT language, donor_lat, donor_lon, delivery_mode, corporate"
                + " FROM offer WHERE id = ?").param(offerId).query().singleRow();
        List<Map<String, Object>> rejected = new ArrayList<>();
        for (Map<String, Object> l : jdbc.sql("SELECT item_code, status FROM offer_line WHERE offer_id = ?"
                + " AND (status = 'REDIRECTED' OR matched_qty = 0) ORDER BY id").param(offerId).query().listOfRows()) {
            rejected.add(Map.of("itemCode", l.get("item_code"),
                    "reason", "REDIRECTED".equals(l.get("status")) ? "NOT_ACCEPTED" : "NO_NEED"));
        }
        if (!rejected.isEmpty()) {
            saveRedirect(offerId, (String) offer.get("language"), rejected,
                    ((Number) offer.get("donor_lat")).doubleValue(), ((Number) offer.get("donor_lon")).doubleValue());
        }
        boolean pickup = "PICKUP".equals(offer.get("delivery_mode"));
        notifyAfterOffer(user, offerId, pickup, anyProposal);
        audit.log(user.username(), "OFFER_MADE", "offer " + offerId + " via " + channel
                + (Boolean.TRUE.equals(offer.get("corporate")) ? " (corporate)" : "") + (pickup ? " (pickup)" : ""));
    }

    /**
     * Used only when the AI service cannot be reached: the donor pressed "Give" on a listed need, so the item is
     * known from that need and the quantity is the first number they typed. Returns null if no need was chosen.
     */
    public Map<String, Object> lineForChosenNeed(Long needId, String text) {
        if (needId == null) {
            return null;
        }
        List<String> codes = jdbc.sql("SELECT item_code FROM need WHERE id = ? AND status = 'VERIFIED'")
                .param(needId).query(String.class).list();
        if (codes.isEmpty()) {
            return null;
        }
        java.util.regex.Matcher number = java.util.regex.Pattern.compile("\\d{1,6}").matcher(text == null ? "" : text);
        boolean stated = number.find();
        Map<String, Object> line = new LinkedHashMap<>();
        line.put("itemCode", codes.get(0));
        line.put("quantity", stated ? Integer.parseInt(number.group()) : 1);
        line.put("quantityEstimated", !stated);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("language", "en");
        result.put("method", "chosen-need");
        result.put("lines", List.of(line));
        return result;
    }

    private static Map<String, Object> matchLine(int index, String code, int quantity) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("index", index);
        m.put("itemCode", code);
        m.put("quantity", quantity);
        return m;
    }

    private static Long lineIdAt(List<Long> lineIds, int index) {
        return index >= 0 && index < lineIds.size() ? lineIds.get(index) : null;
    }

    private static double km(Map<String, Object> allocation) {
        Object value = allocation.get("distanceKm");
        return value == null ? 0 : ((Number) value).doubleValue();
    }

    /**
     * Asks the matcher for a plan, sorted by need number (always the same locking order). If the matcher cannot
     * be reached, a simple plan is made here instead, so that donations can still be placed.
     */
    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> plan(List<Map<String, Object>> lines, List<Map<String, Object>> needs,
                                           double lat, double lon, boolean corporate) {
        List<Map<String, Object>> plan;
        try {
            Map<String, Object> reply = ai.match(lines, needs, lat, lon, corporate);
            plan = "v0.8".equals(reply.get("matchingVersion"))
                    ? new ArrayList<>((List<Map<String, Object>>) reply.getOrDefault("allocations", List.of()))
                    : advancedPlan(lines, needs, corporate); // supports the already-built v0.7 AI service
        } catch (RuntimeException e) {
            log.warn("The matcher did not answer, using the simple plan: {}", e.getMessage());
            plan = advancedPlan(lines, needs, corporate);
        }
        plan.sort(Comparator.comparingLong(a -> ((Number) a.get("needId")).longValue()));
        return plan;
    }

    /** Ranked fallback if the enhanced OR-Tools image has not been rebuilt. Respect line and need bounds. */
    public static List<Map<String,Object>> advancedPlan(List<Map<String,Object>> lines,List<Map<String,Object>> needs,boolean corporate) {
        Map<Long,Integer> remaining=new HashMap<>();
        for(Map<String,Object> n:needs) remaining.put(((Number)n.get("needId")).longValue(),((Number)n.get("remaining")).intValue());
        List<Map<String,Object>> result=new ArrayList<>();
        for(Map<String,Object> line:lines) {
            int left=((Number)line.get("quantity")).intValue(); int used=0;
            for(Map<String,Object> n:byUrgencyThenDistance(needs,(String)line.get("itemCode"))) {
                if(left<=0||(!corporate&&used>=2)) break;
                long id=((Number)n.get("needId")).longValue(); int take=Math.min(left,remaining.getOrDefault(id,0));
                if(take<=0)continue;
                Map<String,Object> a=new LinkedHashMap<>();a.put("lineIndex",line.get("index"));a.put("needId",id);a.put("quantity",take);a.put("distanceKm",n.get("distanceKm"));
                result.add(a);remaining.merge(id,-take,Integer::sum);left-=take;used++;
            }
        }
        return result;
    }

    /** Fallback without the optimiser: each item goes to the most urgent need first, then the nearest. */
    public static List<Map<String, Object>> simplePlan(List<Map<String, Object>> lines, List<Map<String, Object>> needs) {
        Map<Long, Integer> remaining = new HashMap<>();
        for (Map<String, Object> n : needs) {
            remaining.put(((Number) n.get("needId")).longValue(), ((Number) n.get("remaining")).intValue());
        }
        List<Map<String, Object>> plan = new ArrayList<>();
        for (Map<String, Object> line : lines) {
            int left = ((Number) line.get("quantity")).intValue();
            for (Map<String, Object> n : byUrgencyThenDistance(needs, (String) line.get("itemCode"))) {
                long needId = ((Number) n.get("needId")).longValue();
                int take = Math.min(left, remaining.getOrDefault(needId, 0));
                if (take <= 0) {
                    continue;
                }
                Map<String, Object> a = new LinkedHashMap<>();
                a.put("lineIndex", line.get("index"));
                a.put("needId", needId);
                a.put("quantity", take);
                a.put("distanceKm", n.get("distanceKm"));
                plan.add(a);
                remaining.merge(needId, -take, Integer::sum);
                left -= take;
            }
        }
        return plan;
    }

    private static List<Map<String, Object>> byUrgencyThenDistance(List<Map<String, Object>> needs, String itemCode) {
        return needs.stream().filter(n -> itemCode.equals(n.get("itemCode")))
                .sorted(Comparator.comparingInt((Map<String, Object> n) -> switch (String.valueOf(n.get("priority"))) {
                    case "HIGH" -> 0;
                    case "MEDIUM" -> 1;
                    default -> 2;
                }).thenComparingDouble(n -> km(n) * 10 - (n.get("rankBonus") instanceof Number b ? b.doubleValue() : 0))).toList();
    }

    /** Locks every camp among the candidate needs, lowest number first: no two offers can block each other. */
    private void lockCamps(List<Map<String, Object>> needs) {
        TreeSet<Long> camps = new TreeSet<>();
        for (Map<String, Object> n : needs) {
            camps.add(((Number) n.get("campId")).longValue());
        }
        for (Long camp : camps) {
            jdbc.sql("SELECT id FROM camp WHERE id = ? FOR UPDATE").param(camp).query(Long.class).list();
        }
    }

    /**
     * Locks the need row and takes at most what is still open. Returns the quantity taken.
     * A near match (proposed) does not reserve the need: it is checked again when the coordinator approves it.
     */
    private int allocate(Long lineId, long needId, int wanted, double km, boolean proposed, boolean pickup) {
        if (lineId == null || wanted <= 0) {
            return 0;
        }
        List<Map<String, Object>> rows = jdbc.sql("SELECT camp_id, quantity - allocated AS remaining, priority, stock_on_hand FROM need"
                        + " WHERE id = ? AND status = 'VERIFIED' AND EXISTS (SELECT 1 FROM camp c WHERE c.id=need.camp_id AND c.status='VERIFIED') FOR UPDATE")
                .param(needId).query().listOfRows();
        if (rows.isEmpty()) {
            return 0;
        }
        int qty = Math.min(wanted, ((Number) rows.get(0).get("remaining")).intValue());
        if (qty <= 0) {
            return 0;
        }
        Map<String,Object> snapshot=rows.get(0);
        String context="Verified need · " + snapshot.get("priority") + " priority · " + String.format(java.util.Locale.ROOT,"%.1f",km) + " km straight-line · " + snapshot.get("remaining") + " open before placement · "
                + (snapshot.get("stock_on_hand")==null ? "camp stock not reported" : "reported stock " + snapshot.get("stock_on_hand"))
                + (pickup ? " · estimated eligible pickup slots " + pickupCapacity(((Number)snapshot.get("camp_id")).longValue()) : " · self delivery")
                + (proposed ? " · near match requires approval" : "");
        if (proposed) {
            jdbc.sql("INSERT INTO allocation (offer_line_id, need_id, quantity, distance_km, status, near_match, match_context)"
                            + " VALUES (?, ?, ?, ?, 'PROPOSED', TRUE, ?)")
                    .param(lineId).param(needId).param(qty).param(km).param(context).update();
            return qty;
        }
        long campId = ((Number) rows.get(0).get("camp_id")).longValue();
        LocalDateTime start = slots.nextFreeSlot(campId);
        jdbc.sql("UPDATE need SET allocated = allocated + ? WHERE id = ?").param(qty).param(needId).update();
        Long allocationId = jdbc.sql("INSERT INTO allocation (offer_line_id, need_id, quantity, distance_km,"
                        + " slot_start, slot_end, match_context) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
                .param(lineId).param(needId).param(qty).param(km)
                .param(Timestamp.valueOf(start)).param(Timestamp.valueOf(start.plusHours(1))).param(context)
                .query(Long.class).single();
        if (pickup) {
            transport.request(allocationId, campId, null);
        }
        return qty;
    }

    /** Sets a line's matched quantity and status from its allocations. Used after every change. */
    private void recomputeLine(long lineId) {
        Map<String, Object> r = jdbc.sql("SELECT l.quantity,"
                        + " COALESCE((SELECT SUM(a.quantity) FROM allocation a WHERE a.offer_line_id = l.id"
                        + " AND a.status IN ('SCHEDULED', 'DELIVERED')), 0) AS firm,"
                        + " COALESCE((SELECT SUM(a.quantity) FROM allocation a WHERE a.offer_line_id = l.id"
                        + " AND a.status = 'PROPOSED'), 0) AS proposed,"
                        + " (SELECT count(*) FROM allocation a WHERE a.offer_line_id = l.id) AS total"
                        + " FROM offer_line l WHERE l.id = ?")
                .param(lineId).query().singleRow();
        int quantity = ((Number) r.get("quantity")).intValue();
        int firm = ((Number) r.get("firm")).intValue();
        int proposed = ((Number) r.get("proposed")).intValue();
        long total = ((Number) r.get("total")).longValue();
        String status;
        if (firm + proposed == 0) {
            status = total > 0 ? "CANCELLED" : "NO_NEED";
        } else if (proposed > 0) {
            status = "REVIEW";
        } else {
            status = firm < quantity ? "PARTIAL" : "MATCHED";
        }
        jdbc.sql("UPDATE offer_line SET matched_qty = ?, status = ? WHERE id = ?")
                .param(firm + proposed).param(status).param(lineId).update();
    }

    /** The polite message for items that cannot be used now, and the needs suggested instead. */
    @SuppressWarnings("unchecked")
    private void saveRedirect(Long offerId, String language, List<Map<String, Object>> rejected,
                              double lat, double lon) {
        String message;
        String suggestionIds = "";
        try {
            List<Map<String, Object>> open = new ArrayList<>();
            for (OpenNeedView n : needService.openNear(lat, lon)) {
                if (open.size() >= 60) {
                    break;
                }
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("needId", n.id());
                m.put("itemCode", n.itemCode());
                m.put("campName", n.campName());
                m.put("remaining", n.remaining());
                m.put("unit", n.unit());
                m.put("priority", n.priority());
                m.put("distanceKm", n.distanceKm());
                open.add(m);
            }
            Map<String, Object> reply = ai.redirect(language, rejected, open, settings.llmForCalls());
            message = String.valueOf(reply.getOrDefault("message", ""));
            List<Object> ids = (List<Object>) reply.getOrDefault("suggestionNeedIds", List.of());
            suggestionIds = String.join(",", ids.stream().map(String::valueOf).toList());
        } catch (RuntimeException e) {
            // The offer itself must not fail because the message could not be written.
            log.warn("Redirect message could not be prepared: {}", e.getMessage());
            message = "Thank you for wanting to help. Some of these items cannot be used by a camp at the moment."
                    + " Please look at the live board to see what is needed now.";
        }
        jdbc.sql("UPDATE offer SET redirect_message = ?, suggestion_need_ids = ? WHERE id = ?")
                .param(message).param(suggestionIds).param(offerId).update();
    }

    private void notifyAfterOffer(CurrentUser user, Long offerId, boolean pickup, boolean anyProposal) {
        List<Map<String, Object>> rows = jdbc.sql("SELECT a.quantity, a.status, i.name AS item_name, i.unit,"
                        + " c.name AS camp_name, ni.name AS needed_name,"
                        + " to_char(a.slot_start, 'DD Mon, HH24:MI') AS slot," + PICKUP_WHEN
                        + " FROM allocation a JOIN offer_line l ON l.id = a.offer_line_id"
                        + " JOIN offer o ON o.id = l.offer_id"
                        + " JOIN item i ON i.code = l.item_code JOIN need n ON n.id = a.need_id"
                        + " JOIN item ni ON ni.code = n.item_code JOIN camp c ON c.id = n.camp_id"
                        + " WHERE l.offer_id = ? ORDER BY a.id")
                .param(offerId).query().listOfRows();
        if (rows.isEmpty()) {
            return;
        }
        StringBuilder donor = new StringBuilder("Offer " + offerId + ": ");
        StringBuilder staff = new StringBuilder();
        for (Map<String, Object> r : rows) {
            String what = r.get("quantity") + " " + r.get("unit") + " of " + r.get("item_name");
            if ("PROPOSED".equals(r.get("status"))) {
                donor.append(what).append(" is a near match for ").append(r.get("needed_name")).append(" at ")
                        .append(r.get("camp_name")).append(" and waits for the coordinator's approval. ");
                staff.append(what).append(" offered for ").append(r.get("needed_name")).append(" at ")
                        .append(r.get("camp_name")).append(". ");
            } else if (pickup) {
                donor.append("pickup requested for ").append(what).append(", going to ").append(r.get("camp_name"))
                        .append(r.get("pickup_when") == null ? " (expected " + r.get("slot") + "). "
                                : " (you asked for " + r.get("pickup_when") + "). ");
            } else {
                donor.append("please bring ").append(what).append(" to ").append(r.get("camp_name")).append(" on ")
                        .append(r.get("slot")).append(". ");
            }
        }
        notifications.toUser(user.id(), "DELIVERY", donor.toString().trim(), "my-offers");
        if (anyProposal) {
            notifications.toRole("COORDINATOR", "APPROVAL", "Near-match offer waiting for your approval: "
                    + staff.toString().trim(), "verify");
        }
    }

    // ---------------------------------------------------------------- reading offers

    public OfferView get(Long offerId) {
        List<Map<String, Object>> offers = jdbc.sql("SELECT o.*, u.display_name," + PICKUP_WHEN + ","
                        + " to_char(o.created_at, 'DD Mon YYYY, HH24:MI') AS created"
                        + " FROM offer o JOIN app_user u ON u.id = o.donor_id WHERE o.id = ?")
                .param(offerId).query().listOfRows();
        if (offers.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Offer not found");
        }
        Map<String, Object> o = offers.get(0);
        List<Map<String, Object>> lineRows = jdbc.sql("SELECT l.*, i.name AS item_name, i.unit, i.accepted"
                        + " FROM offer_line l JOIN item i ON i.code = l.item_code WHERE l.offer_id = ? ORDER BY l.id")
                .param(offerId).query().listOfRows();
        List<LineView> lines = new ArrayList<>();
        for (Map<String, Object> l : lineRows) {
            Long lineId = ((Number) l.get("id")).longValue();
            List<AllocationView> allocations = jdbc.sql("SELECT a.id, a.need_id, c.name AS camp_name,"
                            + " c.address AS camp_address, c.lat AS camp_lat, c.lon AS camp_lon, a.quantity,"
                            + " a.distance_km, to_char(a.slot_start, 'DD Mon YYYY, HH24:MI') AS slot_start,"
                            + " to_char(a.slot_end, 'HH24:MI') AS slot_end, a.status,"
                            + " n.quantity AS need_quantity, n.delivered AS need_delivered, a.near_match,"
                            + " ni.name AS needed_item_name, a.decision_note, a.pickup_status,"
                            + " p.name AS partner_name, p.phone AS partner_phone,"
                            + " c.contact_name AS camp_contact_name, c.contact_phone AS camp_contact_phone"
                            + " FROM allocation a JOIN need n ON n.id = a.need_id JOIN camp c ON c.id = n.camp_id"
                            + " JOIN item ni ON ni.code = n.item_code"
                            + " LEFT JOIN transport_partner p ON p.id = a.partner_id"
                            + " WHERE a.offer_line_id = ? ORDER BY a.id")
                    .param(lineId).query(AllocationView.class).list();
            lines.add(new LineView(lineId, (String) l.get("item_code"), (String) l.get("item_name"),
                    (String) l.get("unit"), ((Number) l.get("quantity")).intValue(),
                    (Boolean) l.get("quantity_estimated"), (Boolean) l.get("accepted"),
                    ((Number) l.get("matched_qty")).intValue(), (String) l.get("status"), allocations));
        }
        return new OfferView(offerId, (String) o.get("display_name"), (String) o.get("channel"),
                (String) o.get("language"), (String) o.get("method"), (String) o.get("raw_text"),
                (String) o.get("area_name"), (Boolean) o.get("corporate"), (String) o.get("redirect_message"),
                (String) o.get("created"), (String) o.get("delivery_mode"), (String) o.get("pickup_address"),
                lines, suggestions(o), (String) o.get("pickup_when"),
                jdbc.sql(STANDBY_SELECT + "WHERE l.offer_id = ? ORDER BY s.id").param(offerId)
                        .query(StandbyView.class).list());
    }

    /** The needs suggested instead of unusable items, if they are still open, in the suggested order. */
    private List<OpenNeedView> suggestions(Map<String, Object> offer) {
        String ids = (String) offer.get("suggestion_need_ids");
        if (ids == null || ids.isBlank()) {
            return List.of();
        }
        List<OpenNeedView> open = needService.openNear(((Number) offer.get("donor_lat")).doubleValue(),
                ((Number) offer.get("donor_lon")).doubleValue());
        List<OpenNeedView> out = new ArrayList<>();
        for (String id : ids.split(",")) {
            for (OpenNeedView n : open) {
                if (String.valueOf(n.id()).equals(id.trim())) {
                    out.add(n);
                }
            }
        }
        return out;
    }

    public List<OfferView> mine(CurrentUser user) { return mine(user,0); }

    public List<OfferView> mine(CurrentUser user,int offset) {
        List<Long> ids = jdbc.sql("SELECT id FROM offer WHERE donor_id = ? ORDER BY id DESC LIMIT 20 OFFSET ?")
                .param(user.id()).param(offset).query(Long.class).list();
        return ids.stream().map(this::get).toList();
    }

    public List<DeliveryView> deliveries(String status) {
        return jdbc.sql("SELECT a.id, u.display_name AS donor_name, u.phone AS donor_phone,"
                        + " o.area_name AS donor_area, c.name AS camp_name, i.name AS item_name, i.unit,"
                        + " a.quantity, to_char(a.slot_start, 'DD Mon, HH24:MI') AS slot_start,"
                        + " to_char(a.slot_end, 'HH24:MI') AS slot_end, a.status, o.delivery_mode, a.pickup_status,"
                        + " a.partner_id, p.name AS partner_name, a.near_match, ni.name AS needed_item_name,"
                        + PICKUP_WHEN
                        + " FROM allocation a JOIN need n ON n.id = a.need_id JOIN camp c ON c.id = n.camp_id"
                        + " JOIN item ni ON ni.code = n.item_code JOIN offer_line l ON l.id = a.offer_line_id"
                        + " JOIN item i ON i.code = l.item_code JOIN offer o ON o.id = l.offer_id"
                        + " JOIN app_user u ON u.id = o.donor_id"
                        + " LEFT JOIN transport_partner p ON p.id = a.partner_id"
                        + " WHERE a.status = ? ORDER BY a.slot_start, c.name, a.id LIMIT 500")
                .param(status).query(DeliveryView.class).list();
    }

    // ---------------------------------------------------------------- deliveries

    /** Camp confirms the goods arrived: the need's delivered count goes up and the donor is thanked. */
    @Transactional
    public void markDelivered(CurrentUser user, Long allocationId) { markDelivered(user,allocationId,false); }

    @Transactional
    public void markDelivered(CurrentUser user, Long allocationId, boolean proofFollows) {
        List<Map<String, Object>> rows = jdbc.sql(ALLOCATION_FOR_CHANGE + "AND a.status = 'SCHEDULED'"
                + " FOR UPDATE OF a").param(allocationId).query().listOfRows();
        if (rows.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "No scheduled delivery with this number");
        }
        Map<String, Object> row = rows.get(0);
        int qty = ((Number) row.get("quantity")).intValue();
        jdbc.sql("UPDATE allocation SET status = 'DELIVERED', delivered_at = now(), receipt_recorded_by=? WHERE id = ?")
                .param(user.id()).param(allocationId).update();
        jdbc.sql("UPDATE need SET delivered = delivered + ? WHERE id = ?").param(qty)
                .param(((Number) row.get("need_id")).longValue()).update();
        notifications.toUser(((Number) row.get("donor_id")).longValue(), "THANKS", "Thank you. " + row.get("camp_name")
                + " has received your " + qty + " " + row.get("unit") + " of " + row.get("item_name") + ".",
                "my-offers");
        audit.log(user.username(), "DELIVERY_RECEIVED", "allocation " + allocationId);
        if(!proofFollows)audit.receipt(allocationId);
    }

    /**
     * Frees a delivery that will not happen, so the need is open again for other donors.
     * The donor can cancel their own delivery. Camp staff can mark a delivery as not arrived.
     */
    @Transactional
    public void release(CurrentUser user, Long allocationId) {
        List<Map<String, Object>> rows = jdbc.sql(ALLOCATION_FOR_CHANGE + "AND a.status IN ('SCHEDULED',"
                + " 'PROPOSED') FOR UPDATE OF a").param(allocationId).query().listOfRows();
        if (rows.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "No open delivery with this number");
        }
        Map<String, Object> row = rows.get(0);
        boolean owner = ((Number) row.get("donor_id")).longValue() == user.id();
        boolean staff = user.hasAnyRole("VOLUNTEER", "COORDINATOR", "ADMIN");
        if (!owner && !staff) {
            throw new ApiException(HttpStatus.FORBIDDEN, "You are not allowed to do this");
        }
        if (owner && "PICKED_UP".equals(row.get("pickup_status"))) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "The items have already been picked up, so this delivery cannot be cancelled");
        }
        int qty = ((Number) row.get("quantity")).intValue();
        jdbc.sql("UPDATE allocation SET status = 'CANCELLED', decided_by = ?, decided_at = now(),"
                        + " decision_note = ? WHERE id = ?")
                .param(user.id()).param(owner ? "Cancelled by the donor" : "Marked as not arrived")
                .param(allocationId).update();
        if ("SCHEDULED".equals(row.get("status"))) {
            jdbc.sql("UPDATE need SET allocated = allocated - ? WHERE id = ?").param(qty)
                    .param(((Number) row.get("need_id")).longValue()).update();
        }
        recomputeLine(((Number) row.get("offer_line_id")).longValue());
        String what = qty + " " + row.get("unit") + " of " + row.get("item_name") + " for " + row.get("camp_name");
        if (!owner) {
            notifications.toUser(((Number) row.get("donor_id")).longValue(), "DELIVERY", "Your delivery of " + what
                    + " was marked as not arrived, so the need is open again. You can offer again at any time.",
                    "my-offers");
        } else if (row.get("partner_id") != null) {
            notifications.toPartner(((Number) row.get("partner_id")).longValue(), "PICKUP", "Pickup "
                    + TransportService.trackingCode(allocationId) + " was cancelled by the donor.", "pickups");
        }
        audit.log(user.username(), owner ? "DELIVERY_CANCELLED" : "DELIVERY_NOT_ARRIVED",
                "allocation " + allocationId);
    }

    // ---------------------------------------------------------------- standby stock

    /**
     * A donor says yes to "a camp needs your items now, can you still give them?". One short transaction:
     * the camp and the need are locked, the donor is given at most what the need still has open, and a new
     * delivery pass is made for it. If other donors covered the need in the meantime, nothing is taken and
     * the items stay on standby. Returns the number of the new offer, or null when nothing could be placed.
     */
    @Transactional
    public Long giveFromStandby(CurrentUser user, Long standbyId, String deliveryMode, String pickupAddress,
                                String pickupPhone, String pickupDate, String pickupWindow) {
        List<Map<String, Object>> rows = jdbc.sql("SELECT s.quantity, s.item_code, s.lat, s.lon, s.area_name,"
                        + " s.need_id, i.name AS item_name, i.unit FROM standby s JOIN item i ON i.code = s.item_code"
                        + " WHERE s.id = ? AND s.donor_id = ? AND s.status = 'ASKED' FOR UPDATE OF s")
                .param(standbyId).param(user.id()).query().listOfRows();
        if (rows.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "This request is no longer waiting for your answer");
        }
        Map<String, Object> row = rows.get(0);
        long needId = ((Number) row.get("need_id")).longValue();
        int offered = ((Number) row.get("quantity")).intValue();
        double lat = ((Number) row.get("lat")).doubleValue();
        double lon = ((Number) row.get("lon")).doubleValue();
        OfferRequest req = new OfferRequest("LIST", null, null, null, lat, lon, (String) row.get("area_name"),
                false, needId, deliveryMode, pickupAddress, pickupPhone, pickupDate, pickupWindow, null);
        checkDeliveryChoice(user, req);

        // Same locking order as a new offer: camp first, then the need.
        List<Map<String, Object>> camp = jdbc.sql("SELECT c.id," + DISTANCE_KM + " FROM need n JOIN camp c"
                        + " ON c.id = n.camp_id WHERE n.id = :need")
                .param("lon", lon).param("lat", lat).param("need", needId).query().listOfRows();
        int take = 0;
        if (!camp.isEmpty()) {
            jdbc.sql("SELECT id FROM camp WHERE id = ? FOR UPDATE").param(((Number) camp.get(0).get("id")).longValue())
                    .query(Long.class).list();
            List<Integer> open = jdbc.sql("SELECT quantity - allocated FROM need WHERE id = ?"
                    + " AND status = 'VERIFIED' FOR UPDATE").param(needId).query(Integer.class).list();
            take = open.isEmpty() ? 0 : Math.min(offered, Math.max(0, open.get(0)));
        }
        if (take == 0) {
            jdbc.sql("UPDATE standby SET status = 'WAITING', need_id = NULL, asked_at = NULL WHERE id = ?")
                    .param(standbyId).update();
            return null;
        }
        String text = "From the standby list: " + take + " " + row.get("unit") + " of " + row.get("item_name");
        Map<String, Object> line = matchLine(0, (String) row.get("item_code"), take);
        line.put("accepted", true);
        line.put("estimated", false);
        Long offerId = save(user, req, "LIST", text, "en", "standby", List.of(line), null, Plan.EMPTY);
        Long lineId = jdbc.sql("SELECT id FROM offer_line WHERE offer_id = ?").param(offerId)
                .query(Long.class).single();
        boolean pickup = "PICKUP".equalsIgnoreCase(deliveryMode);
        int given = allocate(lineId, needId, take, km(camp.get(0)), false, pickup);
        recomputeLine(lineId);
        if (given >= offered) {
            jdbc.sql("UPDATE standby SET status = 'GIVEN', closed_at = now() WHERE id = ?").param(standbyId).update();
        } else {
            jdbc.sql("UPDATE standby SET quantity = ?, status = 'WAITING', need_id = NULL, asked_at = NULL"
                    + " WHERE id = ?").param(offered - given).param(standbyId).update();
        }
        notifyAfterOffer(user, offerId, pickup, false);
        audit.log(user.username(), "STANDBY_GIVEN", "standby " + standbyId + " -> offer " + offerId + ", "
                + given + " of " + offered);
        return offerId;
    }

    private static final String ALLOCATION_FOR_CHANGE =
            "SELECT a.need_id, a.quantity, a.status, a.offer_line_id, a.pickup_status, a.partner_id, o.donor_id,"
            + " o.delivery_mode, n.camp_id, i.name AS item_name, i.unit, ni.name AS needed_name,"
            + " c.name AS camp_name"
            + " FROM allocation a JOIN offer_line l ON l.id = a.offer_line_id JOIN offer o ON o.id = l.offer_id"
            + " JOIN item i ON i.code = l.item_code JOIN need n ON n.id = a.need_id"
            + " JOIN item ni ON ni.code = n.item_code JOIN camp c ON c.id = n.camp_id WHERE a.id = ? ";

    // ---------------------------------------------------------------- near matches

    /** Near-match offers waiting for a coordinator: most urgent need first. */
    public List<ProposalView> proposals() {
        return jdbc.sql("SELECT a.id, o.id AS offer_id, u.display_name AS donor_name, o.area_name AS donor_area,"
                        + " oi.name AS offered_item_name, oi.unit, a.quantity, n.id AS need_id,"
                        + " ni.name AS needed_item_name, c.name AS camp_name, c.district,"
                        + " (n.quantity - n.allocated) AS need_remaining, n.priority, a.distance_km,"
                        + " to_char(a.created_at, 'DD Mon HH24:MI') AS created_at, s.note AS guidance,"
                        + " o.delivery_mode, o.raw_text"
                        + " FROM allocation a JOIN offer_line l ON l.id = a.offer_line_id"
                        + " JOIN offer o ON o.id = l.offer_id JOIN app_user u ON u.id = o.donor_id"
                        + " JOIN item oi ON oi.code = l.item_code JOIN need n ON n.id = a.need_id"
                        + " JOIN item ni ON ni.code = n.item_code JOIN camp c ON c.id = n.camp_id"
                        + " LEFT JOIN item_substitute s ON s.need_item = n.item_code AND s.offer_item = l.item_code"
                        + " WHERE a.status = 'PROPOSED'"
                        + " ORDER BY CASE n.priority WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END, a.id"
                        + " LIMIT 200")
                .query(ProposalView.class).list();
    }

    /**
     * A coordinator approves or declines a near match. Approving takes only what the need still has open at
     * that moment, so a need that was filled in the meantime is never over-filled.
     */
    @Transactional
    public Map<String, Object> decide(CurrentUser user, Long allocationId, boolean approve, String noteRaw) {
        List<Map<String, Object>> rows = jdbc.sql(ALLOCATION_FOR_CHANGE + "AND a.status = 'PROPOSED'"
                + " FOR UPDATE OF a").param(allocationId).query().listOfRows();
        if (rows.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "No near-match offer with this number is waiting");
        }
        Map<String, Object> row = rows.get(0);
        long donorId = ((Number) row.get("donor_id")).longValue();
        if (donorId == user.id() && !user.hasAnyRole("ADMIN")) {
            throw new ApiException(HttpStatus.FORBIDDEN, "An offer must be approved by someone other than the donor");
        }
        long lineId = ((Number) row.get("offer_line_id")).longValue();
        long needId = ((Number) row.get("need_id")).longValue();
        long campId = ((Number) row.get("camp_id")).longValue();
        int offered = ((Number) row.get("quantity")).intValue();
        String note = clean(noteRaw, 300);
        String what = row.get("unit") + " of " + row.get("item_name") + " for " + row.get("needed_name") + " at "
                + row.get("camp_name");

        Map<String, Object> out = new LinkedHashMap<>();
        int take = 0;
        if (approve) {
            // Same locking order as a new offer: camp first, then the need.
            jdbc.sql("SELECT id FROM camp WHERE id = ? FOR UPDATE").param(campId).query(Long.class).list();
            List<Integer> open = jdbc.sql("SELECT quantity - allocated FROM need WHERE id = ?"
                    + " AND status = 'VERIFIED' FOR UPDATE").param(needId).query(Integer.class).list();
            take = open.isEmpty() ? 0 : Math.min(offered, Math.max(0, open.get(0)));
            if (take == 0) {
                note = "The need was filled before this offer was reviewed";
            }
        } else if (note.length() < 5) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please give a reason for declining this offer");
        }

        if (take > 0) {
            LocalDateTime start = slots.nextFreeSlot(campId);
            jdbc.sql("UPDATE need SET allocated = allocated + ? WHERE id = ?").param(take).param(needId).update();
            jdbc.sql("UPDATE allocation SET status = 'SCHEDULED', quantity = ?, slot_start = ?, slot_end = ?,"
                            + " decided_by = ?, decided_at = now(), decision_note = ? WHERE id = ?")
                    .param(take).param(Timestamp.valueOf(start)).param(Timestamp.valueOf(start.plusHours(1)))
                    .param(user.id()).param(note).param(allocationId).update();
            boolean pickup = "PICKUP".equals(row.get("delivery_mode"));
            if (pickup) {
                transport.request(allocationId, campId, null);
            }
            String when = start.format(java.time.format.DateTimeFormatter.ofPattern("dd MMM, HH:mm"));
            notifications.toUser(donorId, "DELIVERY", "Approved: " + take + " " + what + ". "
                    + (pickup ? "A pickup has been requested." : "Please bring the items on " + when + "."),
                    "my-offers");
            audit.log(user.username(), "NEAR_MATCH_APPROVED", "allocation " + allocationId + ", " + take + " of "
                    + offered);
            out.put("status", "SCHEDULED");
            out.put("quantity", take);
            out.put("message", take < offered ? "Approved for " + take + " only: that is all the camp still needs."
                    : "Approved. The donor has been told where and when to deliver.");
        } else {
            jdbc.sql("UPDATE allocation SET status = 'DECLINED', decided_by = ?, decided_at = now(),"
                            + " decision_note = ? WHERE id = ?")
                    .param(user.id()).param(note).param(allocationId).update();
            notifications.toUser(donorId, "DELIVERY", "Not accepted this time: " + offered + " " + what + ". Reason: "
                    + note + ".", "my-offers");
            audit.log(user.username(), "NEAR_MATCH_DECLINED", "allocation " + allocationId + ": " + note);
            out.put("status", "DECLINED");
            out.put("quantity", 0);
            out.put("message", approve ? "This need was filled in the meantime, so the offer was declined"
                    + " automatically and the donor was told." : "Declined. The donor has been told why.");
        }
        recomputeLine(lineId);
        return out;
    }

    private static String clean(String value, int max) {
        if (value == null) {
            return "";
        }
        String v = value.replaceAll("[\\p{Cntrl}<>]", " ").trim();
        return v.length() > max ? v.substring(0, max) : v;
    }
}
