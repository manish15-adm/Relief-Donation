package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.web.ApiException;
import com.amnex.uc61.web.Dto.ZoneRequest;
import com.amnex.uc61.web.Dto.ZoneView;
import java.util.List;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Danger zones: circles on the map where it is not safe to go right now (flood, cyclone, ...).
 * Coordinators and admins add, change and close them. Everyone who is signed in sees the open ones.
 * Camps inside a zone are worked out from their position, so a camp added later is covered automatically.
 */
@Service
public class ZoneService {
    static final Set<String> HAZARDS = Set.of("FLOOD", "CYCLONE", "EARTHQUAKE", "FIRE", "LANDSLIDE", "HEATWAVE", "OTHER");
    static final List<String> LEVELS = List.of("WATCH", "WARNING", "SEVERE");

    private static final String INSIDE = "ST_DistanceSphere(ST_SetSRID(ST_MakePoint(c.lon, c.lat), 4326),"
            + " ST_SetSRID(ST_MakePoint(z.lon, z.lat), 4326)) <= z.radius_km * 1000";
    private static final String SELECT = "SELECT z.id, z.name, z.hazard, z.level, z.lat, z.lon, z.radius_km, z.advice,"
            + " z.active, to_char(z.created_at, 'DD Mon HH24:MI') AS since,"
            + " (SELECT count(*) FROM camp c WHERE c.status = 'VERIFIED' AND " + INSIDE + ")::int AS camps_inside,"
            + " COALESCE((SELECT string_agg(c.name, '; ' ORDER BY c.name) FROM camp c"
            + " WHERE c.status = 'VERIFIED' AND " + INSIDE + "), '') AS camp_names"
            + " FROM danger_zone z ";
    private static final String ORDER = " ORDER BY z.active DESC, CASE z.level WHEN 'SEVERE' THEN 0 WHEN 'WARNING' THEN 1"
            + " ELSE 2 END, z.name";

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final NotificationService notifications;

    public ZoneService(JdbcClient jdbc, AuditService audit, NotificationService notifications) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.notifications = notifications;
    }

    /** Zones that are open now, most serious first. */
    public List<ZoneView> active() {
        return jdbc.sql(SELECT + "WHERE z.active" + ORDER).query(ZoneView.class).list();
    }

    /** For staff: open zones, then the most recently closed ones. */
    public List<ZoneView> all() {
        return jdbc.sql(SELECT + ORDER + ", z.closed_at DESC NULLS LAST LIMIT 60").query(ZoneView.class).list();
    }

    public ZoneView get(Long id) {
        return jdbc.sql(SELECT + "WHERE z.id = ?").param(id).query(ZoneView.class).optional()
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "This danger zone does not exist"));
    }

    @Transactional
    public ZoneView create(CurrentUser user, ZoneRequest req) {
        Clean c = check(req);
        Integer same = jdbc.sql("SELECT count(*) FROM danger_zone WHERE lower(name) = lower(?)").param(c.name)
                .query(Integer.class).single();
        if (same > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "A danger zone with this name already exists. Change it or close the old one.");
        }
        Long id = jdbc.sql("INSERT INTO danger_zone (name, hazard, level, lat, lon, radius_km, advice, created_by)"
                        + " VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
                .param(c.name).param(c.hazard).param(c.level).param(c.lat).param(c.lon).param(c.radiusKm)
                .param(c.advice).param(user.id()).query(Long.class).single();
        ZoneView view = get(id);
        audit.log(user.username(), "ZONE_ADDED", c.name + " (" + c.level + " " + c.hazard + ")");
        if (rank(c.level) >= 1) {
            tell(view, "alert");
        }
        return view;
    }

    @Transactional
    public ZoneView update(CurrentUser user, Long id, ZoneRequest req) {
        ZoneView before = get(id);
        if (!Boolean.TRUE.equals(before.active())) {
            throw new ApiException(HttpStatus.CONFLICT, "This danger zone is closed");
        }
        Clean c = check(req);
        Integer same = jdbc.sql("SELECT count(*) FROM danger_zone WHERE lower(name) = lower(?) AND id <> ?")
                .param(c.name).param(id).query(Integer.class).single();
        if (same > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "A danger zone with this name already exists");
        }
        jdbc.sql("UPDATE danger_zone SET name = ?, hazard = ?, level = ?, lat = ?, lon = ?, radius_km = ?, advice = ?"
                        + " WHERE id = ?")
                .param(c.name).param(c.hazard).param(c.level).param(c.lat).param(c.lon).param(c.radiusKm)
                .param(c.advice).param(id).update();
        ZoneView view = get(id);
        audit.log(user.username(), "ZONE_CHANGED", c.name + " (" + before.level() + " to " + c.level + ")");
        if (rank(c.level) > rank(before.level()) && rank(c.level) >= 1) {
            tell(view, "raised");
        }
        return view;
    }

    @Transactional
    public ZoneView close(CurrentUser user, Long id) {
        ZoneView before = get(id);
        if (!Boolean.TRUE.equals(before.active())) {
            return before;
        }
        jdbc.sql("UPDATE danger_zone SET active = FALSE, closed_at = now() WHERE id = ?").param(id).update();
        audit.log(user.username(), "ZONE_CLOSED", before.name());
        if (rank(before.level()) >= 1) {
            String body = "All clear: " + before.name() + " is no longer a danger zone.";
            for (String role : List.of("VOLUNTEER", "TRANSPORT", "COORDINATOR", "ADMIN")) {
                notifications.toRole(role, "ALERT", body, "board");
            }
        }
        return get(id);
    }

    /** The message to volunteers, transport partners and coordinators when a serious zone opens or gets worse. */
    private void tell(ZoneView z, String what) {
        String level = z.level().equals("SEVERE") ? "Severe" : "Warning";
        String camps = z.campsInside() == 0 ? "No camp is inside it."
                : z.campsInside() + (z.campsInside() == 1 ? " camp is" : " camps are") + " inside: " + z.campNames() + ".";
        String body = level + " " + z.hazard().toLowerCase() + " zone" + (what.equals("raised") ? " raised" : "") + ": "
                + z.name() + ". " + camps + " Do not travel there until the coordinator says it is safe.";
        for (String role : List.of("VOLUNTEER", "TRANSPORT", "COORDINATOR", "ADMIN")) {
            notifications.toRole(role, "ALERT", body, "board");
        }
    }

    public static int rank(String level) {
        return LEVELS.indexOf(level);
    }

    public record Clean(String name, String hazard, String level, double lat, double lon, double radiusKm, String advice) {
    }

    public static Clean check(ZoneRequest req) {
        if (req == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please fill in the danger zone");
        }
        String name = req.name() == null ? "" : req.name().trim();
        if (name.length() < 3 || name.length() > 80) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "The zone name must be between 3 and 80 characters");
        }
        String hazard = req.hazard() == null ? "" : req.hazard().trim().toUpperCase();
        if (!HAZARDS.contains(hazard)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose what the danger is");
        }
        String level = req.level() == null ? "" : req.level().trim().toUpperCase();
        if (!LEVELS.contains(level)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose how serious it is: watch, warning or severe");
        }
        if (req.lat() == null || req.lon() == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please pick the centre of the zone on the map");
        }
        if (req.lat() < 6 || req.lat() > 38 || req.lon() < 68 || req.lon() > 98) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "The zone must be inside India");
        }
        if (req.radiusKm() == null || req.radiusKm() < 1 || req.radiusKm() > 300) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "The radius must be between 1 and 300 km");
        }
        String advice = req.advice() == null ? "" : req.advice().trim();
        if (advice.length() > 300) {
            advice = advice.substring(0, 300);
        }
        return new Clean(name, hazard, level, req.lat(), req.lon(), Math.round(req.radiusKm() * 10) / 10.0, advice);
    }
}
