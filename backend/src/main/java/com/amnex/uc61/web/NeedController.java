package com.amnex.uc61.web;

import com.amnex.uc61.security.AuthService;
import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.service.NeedService;
import com.amnex.uc61.service.StandbyService;
import com.amnex.uc61.service.ZoneService;
import com.amnex.uc61.web.Dto.NeedBatchRequest;
import com.amnex.uc61.web.Dto.NeedRequest;
import com.amnex.uc61.web.Dto.NeedView;
import com.amnex.uc61.web.Dto.OpenNeedView;
import com.amnex.uc61.web.Dto.ReviewView;
import com.amnex.uc61.web.Dto.VerifyRequest;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class NeedController {
    /** The board is the same for everyone, so with many people watching it is worked out once every 2 seconds. */
    private static final long BOARD_CACHE_MS = 2000;

    private final NeedService needs;
    private final ZoneService zones;
    private final StandbyService standby;
    private volatile Map<String, Object> boardCache;
    private volatile long boardCachedAt;

    public NeedController(NeedService needs, ZoneService zones, StandbyService standby) {
        this.needs = needs;
        this.zones = zones;
        this.standby = standby;
    }

    /** Several items for one camp in one go, with one proof photo. Each item becomes its own request. */
    @PostMapping("/needs/batch")
    public List<NeedView> postBatch(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                    @RequestBody NeedBatchRequest req) {
        AuthService.requireRole(user, "VOLUNTEER", "COORDINATOR", "ADMIN");
        return needs.createBatch(user, req);
    }

    /** FR-001: an NGO volunteer or coordinator posts a need; it waits for verification. */
    @PostMapping("/needs")
    public NeedView post(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                         @RequestBody NeedRequest req) {
        AuthService.requireRole(user, "VOLUNTEER", "COORDINATOR", "ADMIN");
        return needs.create(user, req);
    }

    @GetMapping("/needs")
    public List<NeedView> list(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                               @RequestParam(name = "status", defaultValue = "PENDING") String status) {
        AuthService.requireRole(user, "VOLUNTEER", "COORDINATOR", "ADMIN");
        return needs.byStatus(status.toUpperCase());
    }

    /** The requests this person posted, with what happened to each. */
    @GetMapping("/needs/mine")
    public List<NeedView> mine(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "VOLUNTEER", "COORDINATOR", "ADMIN");
        return needs.postedBy(user);
    }

    /** What is needed right now, nearest first: shown to donors next to the donation form. */
    @GetMapping("/needs/open")
    public List<OpenNeedView> open(@RequestParam("lat") double lat, @RequestParam("lon") double lon) {
        return needs.openNear(lat, lon);
    }

    /** Pending needs with automatic checks, for the coordinator's review screen. */
    @GetMapping("/needs/reviews")
    public List<ReviewView> reviews(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        return needs.pendingReviews();
    }

    /** The proof photo attached to a need. */
    @GetMapping("/needs/{id}/proof")
    public Map<String, Object> proof(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                     @PathVariable("id") Long id) {
        AuthService.requireRole(user, "VOLUNTEER", "COORDINATOR", "ADMIN");
        return needs.proof(user, id);
    }

    /** FR-001: only a Relief Coordinator (or admin) can verify or reject a need, with a recorded review. */
    @PostMapping("/needs/{id}/verify")
    public NeedView verify(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                           @PathVariable("id") Long id, @RequestBody VerifyRequest req) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        NeedView result = needs.verify(user, id, req);
        boardCache = null;
        if ("VERIFIED".equals(result.status())) {
            // Donors who have this item on standby are asked whether they can still give it.
            standby.sweep();
        }
        return result;
    }

    /** FR-005: the live board (screens refresh it every 5 seconds). */
    @GetMapping("/board")
    public Map<String, Object> board() {
        Map<String, Object> cached = boardCache;
        if (cached != null && System.currentTimeMillis() - boardCachedAt < BOARD_CACHE_MS) {
            return cached;
        }
        List<NeedView> rows = needs.board();
        int met = 0;
        for (NeedView n : rows) {
            if (n.allocated() >= n.quantity()) {
                met++;
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("needs", rows);
        out.put("total", rows.size());
        out.put("met", met);
        out.put("unmet", rows.size() - met);
        out.put("routes", needs.routes());
        out.put("feed", needs.feed());
        out.put("districts", needs.districts());
        out.put("zones", zones.active());
        out.put("updatedAt", java.time.LocalTime.now(java.time.ZoneId.of("Asia/Kolkata"))
                .withNano(0).toString());
        boardCachedAt = System.currentTimeMillis();
        boardCache = out;
        return out;
    }
}
