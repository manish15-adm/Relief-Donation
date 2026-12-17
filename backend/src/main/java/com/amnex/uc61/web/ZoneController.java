package com.amnex.uc61.web;

import com.amnex.uc61.security.AuthService;
import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.service.ZoneService;
import com.amnex.uc61.web.Dto.ZoneRequest;
import com.amnex.uc61.web.Dto.ZoneView;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Danger zones: everyone signed in can see the open ones; coordinators and admins manage them. */
@RestController
@RequestMapping("/api/zones")
public class ZoneController {
    private final ZoneService zones;

    public ZoneController(ZoneService zones) {
        this.zones = zones;
    }

    @GetMapping
    public List<ZoneView> list(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                               @RequestParam(name = "all", defaultValue = "false") boolean all) {
        if (all && user.hasAnyRole("COORDINATOR", "ADMIN")) {
            return zones.all();
        }
        return zones.active();
    }

    @PostMapping
    public ZoneView add(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user, @RequestBody ZoneRequest req) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        return zones.create(user, req);
    }

    @PutMapping("/{id}")
    public ZoneView change(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                           @PathVariable("id") Long id, @RequestBody ZoneRequest req) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        return zones.update(user, id, req);
    }

    @PostMapping("/{id}/close")
    public ZoneView close(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user, @PathVariable("id") Long id) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        return zones.close(user, id);
    }
}
