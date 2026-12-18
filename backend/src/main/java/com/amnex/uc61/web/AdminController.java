package com.amnex.uc61.web;

import com.amnex.uc61.security.AuthService;
import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.service.AiClient;
import com.amnex.uc61.service.AuditService;
import com.amnex.uc61.service.NotificationService;
import com.amnex.uc61.service.SettingsService;
import com.amnex.uc61.service.TransportService;
import com.amnex.uc61.web.Dto.AiSettingsRequest;
import com.amnex.uc61.web.Dto.SettingsRequest;
import com.amnex.uc61.web.Dto.SimulationRequest;
import com.amnex.uc61.web.Dto.SwitchRequest;
import com.amnex.uc61.web.Dto.UserRequest;
import com.amnex.uc61.web.Dto.UserView;
import java.util.LinkedHashMap;
import java.util.List;
import java.time.LocalDate;
import org.springframework.web.bind.annotation.RequestParam;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Administration console: users, the AI model connection, feature switches, the simulation and sent messages. */
@RestController
@RequestMapping("/api/admin")
public class AdminController {
    private final AuthService auth;
    private final SettingsService settings;
    private final AiClient ai;
    private final NotificationService notifications;
    private final TransportService transport;
    private final AuditService audit;

    public AdminController(AuthService auth, SettingsService settings, AiClient ai,
                           NotificationService notifications, TransportService transport, AuditService audit) {
        this.auth = auth;
        this.settings = settings;
        this.ai = ai;
        this.notifications = notifications;
        this.transport = transport;
        this.audit = audit;
    }

    @GetMapping("/receipts")
    public List<Map<String,Object>> receipts(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
       @RequestParam(name="before",required=false) Long before,@RequestParam(name="search",required=false) String search,
       @RequestParam(name="from",required=false) LocalDate from,@RequestParam(name="to",required=false) LocalDate to) {
        AuthService.requireRole(user,"ADMIN");
        return audit.receipts(before,search,from,to);
    }

    // ---------------------------------------------------------------- users

    @GetMapping("/users")
    public List<UserView> users(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "ADMIN");
        return auth.users();
    }

    @PostMapping("/users")
    public UserView addUser(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                            @RequestBody UserRequest req) {
        AuthService.requireRole(user, "ADMIN");
        return auth.addUser(user, req);
    }

    @PostMapping("/users/{id}/active")
    public Map<String, Object> setActive(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                         @PathVariable("id") Long id, @RequestBody SwitchRequest req) {
        AuthService.requireRole(user, "ADMIN");
        auth.setActive(user, id, Boolean.TRUE.equals(req.on()));
        return Map.of("saved", true);
    }

    /** Approves or rejects a volunteer who registered themselves. */
    @PostMapping("/users/{id}/approval")
    public Map<String, Object> approve(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                       @PathVariable("id") Long id, @RequestBody SwitchRequest req) {
        AuthService.requireRole(user, "ADMIN");
        auth.decideRegistration(user, id, Boolean.TRUE.equals(req.on()));
        return Map.of("saved", true);
    }

    @GetMapping("/partners")
    public List<Map<String, Object>> partners(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        return transport.partners();
    }

    // ---------------------------------------------------------------- settings

    @GetMapping("/settings")
    public Map<String, Object> settings(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "ADMIN");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("features", settings.flags());
        out.put("googleMapsKeySaved", !settings.googleMapsKey().isEmpty());
        return out;
    }

    @PostMapping("/settings")
    public Map<String, Object> saveSettings(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                            @RequestBody SettingsRequest req) {
        AuthService.requireRole(user, "ADMIN");
        settings.saveFlags(user, req.features());
        if (req.googleMapsKey() != null) {
            settings.saveGoogleMapsKey(user, req.googleMapsKey());
        }
        return settings(user);
    }

    // ---------------------------------------------------------------- AI model

    /** Connection status and usage. The key itself is never returned. */
    @GetMapping("/ai")
    public Map<String, Object> aiStatus(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "ADMIN");
        Map<String, Object> out = new LinkedHashMap<>(settings.llmStatus());
        Map<String, Object> health = ai.health();
        out.put("serviceUp", "UP".equals(health.get("status")));
        out.put("environmentConfigured", Boolean.TRUE.equals(health.get("llmConfigured")));
        out.put("usage", health.get("llm"));
        return out;
    }

    @PostMapping("/ai")
    public Map<String, Object> saveAi(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                      @RequestBody AiSettingsRequest req) {
        AuthService.requireRole(user, "ADMIN");
        settings.saveLlm(user, req.baseUrl(), req.model(), req.apiKey());
        return aiStatus(user);
    }

    @DeleteMapping("/ai")
    public Map<String, Object> clearAi(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "ADMIN");
        settings.clearLlm(user);
        return aiStatus(user);
    }

    @PostMapping("/ai/test")
    public Map<String, Object> testAi(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "ADMIN");
        return ai.llmTest(settings.llmForCalls());
    }

    /** Runs the labelled test offers through the classifier and reports the accuracy (FR-002). */
    @PostMapping("/ai/evaluate")
    public Map<String, Object> evaluate(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        audit.log(user.username(), "AI_ACCURACY_CHECK", null);
        return ai.evaluate(settings.llmForCalls());
    }

    // ---------------------------------------------------------------- simulation and messages

    /** Compares "donors bring everything to the nearest camp" with "donations are matched first". */
    @PostMapping("/simulation")
    public Map<String, Object> simulate(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                        @RequestBody SimulationRequest req) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("donors", (int) clamp(req.donors(), 400, 50, 2000));
        body.put("seed", (int) clamp(req.seed(), 61, 1, 100000));
        body.put("ignoreRatePercent", clamp(req.ignoreRatePercent(), 15, 0, 90));
        body.put("switchRatePercent", clamp(req.switchRatePercent(), 25, 0, 100));
        body.put("noShowRatePercent", clamp(req.noShowRatePercent(), 10, 0, 90));
        audit.log(user.username(), "SIMULATION_RUN", body.get("donors") + " donors");
        return ai.simulate(body);
    }

    @GetMapping("/messages")
    public List<Map<String, Object>> messages(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "ADMIN");
        return notifications.outbox();
    }

    private static double clamp(Number value, double byDefault, double min, double max) {
        double v = value == null ? byDefault : value.doubleValue();
        return Math.max(min, Math.min(max, v));
    }
}
