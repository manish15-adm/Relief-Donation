package com.amnex.uc61.web;

import com.amnex.uc61.security.AuthService;
import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.service.StandbyService;
import com.amnex.uc61.web.Dto.StandbyAnswer;
import com.amnex.uc61.web.Dto.StandbyView;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Standby stock: offered items that no camp needed then, and the question "can you still give this?". */
@RestController
@RequestMapping("/api/standby")
public class StandbyController {
    private final StandbyService standby;

    public StandbyController(StandbyService standby) {
        this.standby = standby;
    }

    /** The donor's own standby list. */
    @GetMapping("/mine")
    public List<StandbyView> mine(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        return standby.mine(user);
    }

    /** Everything on standby and the totals for each item, for coordinators. */
    @GetMapping
    public Map<String, Object> overview(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        return standby.overview();
    }

    /** The donor answers: yes (with how the items will reach the camp) or no (take them off the list). */
    @PostMapping("/{id}/answer")
    public Map<String, Object> answer(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                      @PathVariable("id") Long id, @RequestBody StandbyAnswer answer) {
        return standby.answer(user, id, answer);
    }
}
