package com.amnex.uc61.web;

import com.amnex.uc61.security.AuthService;
import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.service.AiClient;
import com.amnex.uc61.service.AuditService;
import com.amnex.uc61.service.CampService;
import com.amnex.uc61.service.DemoDataService;
import com.amnex.uc61.service.NotificationService;
import com.amnex.uc61.service.SettingsService;
import com.amnex.uc61.web.Dto.CampDecision;
import com.amnex.uc61.web.Dto.CampRequest;
import com.amnex.uc61.web.Dto.CampView;
import java.util.LinkedHashMap;
import java.time.LocalDate;
import org.springframework.web.bind.annotation.RequestParam;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Master data (items, camps), map settings, audit trail, health check and demo reset. */
@RestController
@RequestMapping("/api")
public class MasterController {
    private static final String DEFAULT_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
    private static final String CAMP_COLUMNS = "SELECT c.id, c.name, c.district, c.address, c.lat, c.lon, c.people,";
    private static final String CAMP_FROM = " c.status, u.display_name AS added_by_name, c.state,"
            + " to_char(c.created_at, 'DD Mon HH24:MI') AS added_at"
            + " FROM camp c LEFT JOIN app_user u ON u.id = c.added_by WHERE ";

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final DemoDataService demoData;
    private final AiClient ai;
    private final SettingsService settings;
    private final NotificationService notifications;
    private final CampService camps;
    private final boolean demoMode;
    private final String mapTileUrl;

    public MasterController(JdbcClient jdbc, AuditService audit, DemoDataService demoData, AiClient ai,
                            SettingsService settings, NotificationService notifications,
                            CampService camps,
                            @Value("${app.show-demo-password:false}") boolean demoMode,
                            @Value("${app.map-tile-url:}") String mapTileUrl) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.demoData = demoData;
        this.ai = ai;
        this.settings = settings;
        this.notifications = notifications;
        this.camps = camps;
        this.demoMode = demoMode;
        this.mapTileUrl = mapTileUrl == null || mapTileUrl.isBlank() ? DEFAULT_TILE_URL : mapTileUrl.trim();
    }

    /** Open to the deployment health check: says only whether each part is up, nothing else. */
    @GetMapping("/health")
    public Map<String, Object> health() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("backend", "UP");
        out.put("database", jdbc.sql("SELECT 'UP'").query(String.class).single());
        Map<String, Object> aiHealth = ai.health();
        Map<String, Object> aiOut = new LinkedHashMap<>();
        aiOut.put("status", aiHealth.getOrDefault("status", "DOWN"));
        aiOut.put("llmConfigured", Boolean.TRUE.equals(aiHealth.get("llmConfigured"))
                || settings.llmForCalls() != null);
        out.put("aiService", aiOut);
        return out;
    }

    /** Settings the screens need after sign-in: map source, feature switches. No secrets. */
    @GetMapping("/config")
    public Map<String, Object> config() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mapTileUrl", mapTileUrl);
        out.put("mapAttribution", mapTileUrl.equals(DEFAULT_TILE_URL) ? "© OpenStreetMap contributors" : "");
        out.put("googleMapsKey", settings.googleMapsKey());
        out.put("features", settings.flags());
        out.put("demoMode", demoMode);
        return out;
    }

    /** Which offered items may stand in for which needed items (near matches). */
    @GetMapping("/substitutes")
    public List<Map<String, Object>> substitutes() {
        return jdbc.sql("SELECT s.need_item AS \"needItem\", n.name AS \"needName\","
                        + " s.offer_item AS \"offerItem\", o.name AS \"offerName\", s.note"
                        + " FROM item_substitute s JOIN item n ON n.code = s.need_item"
                        + " JOIN item o ON o.code = s.offer_item ORDER BY n.name, o.name")
                .query().listOfRows();
    }

    @GetMapping("/items")
    public List<Map<String, Object>> items() {
        return jdbc.sql("SELECT code, name, unit, category, accepted, guide_per_person AS \"guidePerPerson\" FROM item ORDER BY category, name")
                .query().listOfRows();
    }

    /**
     * Donors see verified camps only (without contact details). Volunteers also see locations they added that
     * are still waiting for verification. Coordinators and admins see everything except rejected locations.
     */
    @GetMapping("/camps")
    public List<CampView> camps(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        String contact = " c.contact_name, c.contact_phone,";
        if (user.hasAnyRole("COORDINATOR", "ADMIN")) {
            return jdbc.sql(CAMP_COLUMNS + contact + CAMP_FROM + "c.status <> 'REJECTED' ORDER BY c.name")
                    .query(CampView.class).list();
        }
        if (user.hasAnyRole("VOLUNTEER")) {
            return jdbc.sql(CAMP_COLUMNS + contact + CAMP_FROM
                            + "(c.status = 'VERIFIED' OR (c.status = 'PENDING' AND c.added_by = ?)) ORDER BY c.name")
                    .param(user.id()).query(CampView.class).list();
        }
        return jdbc.sql(CAMP_COLUMNS + " NULL::text AS contact_name, NULL::text AS contact_phone," + CAMP_FROM
                        + "c.status = 'VERIFIED' ORDER BY c.name")
                .query(CampView.class).list();
    }

    /** Locations added by volunteers that wait for approval, oldest first. For coordinators and admins. */
    @GetMapping("/camps/pending")
    public List<CampView> pendingCamps(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        return jdbc.sql(CAMP_COLUMNS + " c.contact_name, c.contact_phone," + CAMP_FROM
                + "c.status = 'PENDING' ORDER BY c.id").query(CampView.class).list();
    }

    /**
     * A coordinator or admin approves or rejects a location added by a volunteer. Approved: the camp can
     * receive needs and donors can see it. Rejected (a reason is required): the requests waiting for that
     * location are sent back to the volunteer with the reason.
     */
    @PostMapping("/camps/{id}/decision")
    public CampView decideCamp(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                               @PathVariable("id") Long id, @RequestBody CampDecision req) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        camps.decide(user, id, req != null && Boolean.TRUE.equals(req.approve()), req == null ? "" : req.reason());
        return jdbc.sql(CAMP_COLUMNS + " c.contact_name, c.contact_phone," + CAMP_FROM + "c.id = ?")
                .param(id).query(CampView.class).single();
    }

    /**
     * Adds a camp location picked on the map. A volunteer's location stays PENDING until a coordinator or
     * admin approves it (on its own, or while verifying the first need posted for it).
     */
    @PostMapping("/camps")
    public CampView addCamp(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                            @RequestBody CampRequest req) {
        AuthService.requireRole(user, "VOLUNTEER", "COORDINATOR", "ADMIN");
        String name = req.name() == null ? "" : req.name().trim();
        if (name.length() < 3 || name.length() > 80) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Camp name must be between 3 and 80 characters");
        }
        if (req.lat() == null || req.lon() == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please pick the camp location on the map");
        }
        if (req.lat() < 6 || req.lat() > 38 || req.lon() < 68 || req.lon() > 98) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "The location must be inside India");
        }
        int people = req.people() == null ? 0 : req.people();
        if (people < 0 || people > 100000) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "People staying must be between 0 and 100000");
        }
        Integer exists = jdbc.sql("SELECT count(*) FROM camp WHERE lower(name) = lower(?)").param(name)
                .query(Integer.class).single();
        if (exists > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "A camp with this name already exists");
        }
        String status = user.hasAnyRole("COORDINATOR", "ADMIN") ? "VERIFIED" : "PENDING";
        Long id = jdbc.sql("INSERT INTO camp (name, district, address, lat, lon, people, contact_name,"
                        + " contact_phone, status, added_by, state)"
                        + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
                .param(name).param(clean(req.district())).param(clean(req.address()))
                .param(req.lat()).param(req.lon()).param(people)
                .param(clean(req.contactName())).param(clean(req.contactPhone()))
                .param(status).param(user.id()).param(clean(req.state()))
                .query(Long.class).single();
        audit.log(user.username(), "CAMP_ADDED", name + " (" + status + ")");
        if (status.equals("PENDING")) {
            notifications.toRole("COORDINATOR", "REVIEW", "New location waiting for your approval: " + name
                    + (clean(req.district()).isEmpty() ? "" : ", " + clean(req.district())), "verify");
        }
        return jdbc.sql(CAMP_COLUMNS + " c.contact_name, c.contact_phone," + CAMP_FROM + "c.id = ?")
                .param(id).query(CampView.class).single();
    }

    private static String clean(String value) {
        if (value == null) {
            return "";
        }
        String v = value.trim();
        return v.length() > 200 ? v.substring(0, 200) : v;
    }

    @GetMapping("/audit")
    public List<Map<String, Object>> auditTrail(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
        @RequestParam(name="before",required=false) Long before,@RequestParam(name="search",required=false) String search,
        @RequestParam(name="from",required=false) LocalDate from,@RequestParam(name="to",required=false) LocalDate to) {
        AuthService.requireRole(user, "ADMIN");
        return audit.latest(before,search,from,to);
    }

    /** Back to the starting data, for demo rehearsals. Removes what was added, keeps the settings. */
    @PostMapping("/admin/reset-demo")
    public Map<String, Object> reset(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "ADMIN");
        demoData.reset();
        audit.log(user.username(), "DEMO_RESET", null);
        return Map.of("reset", true);
    }
}
