package com.amnex.uc61.web;

import com.amnex.uc61.security.AuthService;
import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.service.TransportService;
import com.amnex.uc61.web.Dto.AssignRequest;
import com.amnex.uc61.web.Dto.PickupView;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Pickups for transport and courier partners, and for the coordinators who oversee them. */
@RestController
@RequestMapping("/api/pickups")
public class TransportController {
    private final TransportService transport;

    public TransportController(TransportService transport) {
        this.transport = transport;
    }

    @GetMapping
    public List<PickupView> jobs(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "TRANSPORT", "COORDINATOR", "ADMIN");
        return transport.jobs(user);
    }

    @GetMapping("/nearby")
    public List<Map<String,Object>> nearby(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user,"TRANSPORT");
        return transport.nearby(user);
    }

    @PostMapping("/{id}/claim")
    public Map<String,Object> claim(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,@PathVariable("id") Long id) {
        AuthService.requireRole(user,"TRANSPORT");
        transport.claim(user,id);
        return Map.of("saved",true);
    }

    /** action: accept, decline or picked-up. */
    @PostMapping("/{id}/action/{action}")
    public Map<String, Object> act(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                   @PathVariable("id") Long id, @PathVariable("action") String action) {
        AuthService.requireRole(user, "TRANSPORT", "COORDINATOR", "ADMIN");
        transport.act(user, id, action);
        return Map.of("saved", true);
    }

    @PostMapping("/{id}/assign")
    public Map<String, Object> assign(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                      @PathVariable("id") Long id, @RequestBody AssignRequest req) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        transport.assign(user, id, req.partnerId());
        return Map.of("saved", true);
    }
}
