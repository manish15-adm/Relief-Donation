package com.amnex.uc61.web;

import com.amnex.uc61.security.AuthService;
import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.service.OfferIntake;
import com.amnex.uc61.service.OfferService;
import com.amnex.uc61.service.StandbyService;
import com.amnex.uc61.web.Dto.DecisionRequest;
import com.amnex.uc61.web.Dto.DeliveryView;
import com.amnex.uc61.web.Dto.OfferRequest;
import com.amnex.uc61.web.Dto.OfferView;
import com.amnex.uc61.web.Dto.ProposalView;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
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
public class OfferController {
    private static final Set<String> STATUSES = Set.of("SCHEDULED", "DELIVERED", "CANCELLED");

    private final OfferIntake intake;
    private final OfferService offers;
    private final StandbyService standby;
    @Value("${RELIEFMATCH_CI_RESET:false}") private boolean isolatedCi;

    public OfferController(OfferIntake intake, OfferService offers, StandbyService standby) {
        this.intake = intake;
        this.offers = offers;
        this.standby = standby;
    }

    /**
     * Reads an offer (a photo, spoken or typed words) and answers with the items and quantities it found,
     * without saving anything. The donor checks them, corrects a quantity if needed, and then confirms.
     */
    @PostMapping("/offers/analyse")
    public Map<String, Object> analyse(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                       @RequestBody OfferRequest req) {
        AuthService.requireRole(user, "DONOR", "ADMIN");
        return intake.analyse(user, req);
    }

    /** FR-002 to FR-004: donor makes an offer by text, voice or photo and gets camp + time slot. */
    @PostMapping("/offers")
    public OfferView create(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                            @RequestBody OfferRequest req) {
        AuthService.requireRole(user, "DONOR", "ADMIN");
        if(!isolatedCi)throw new ApiException(HttpStatus.CONFLICT,"Review your match before confirming a donation. Refresh the website to use the new flow.");
        return intake.submit(user, req);
    }

    @PostMapping("/offers/preview")
    public Map<String,Object> preview(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,@RequestBody OfferRequest req){
        AuthService.requireRole(user,"DONOR","ADMIN");
        return intake.preview(user,req);
    }
    public record ConfirmOffer(String token){}
    @PostMapping("/offers/confirm")
    public OfferView confirm(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,@RequestBody ConfirmOffer req){
        AuthService.requireRole(user,"DONOR","ADMIN");
        return intake.confirm(user,req.token());
    }

    @GetMapping("/offers/mine")
    public List<OfferView> mine(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                @RequestParam(name="offset",defaultValue="0") int offset) {
        AuthService.requireRole(user,"DONOR","ADMIN");
        return offers.mine(user,Math.max(0,offset));
    }

    /** Near-match offers waiting for a coordinator's decision. */
    @GetMapping("/offers/proposals")
    public List<ProposalView> proposals(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        return offers.proposals();
    }

    @PostMapping("/offers/proposals/{id}/decide")
    public Map<String, Object> decide(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                      @PathVariable("id") Long id, @RequestBody DecisionRequest req) {
        AuthService.requireRole(user, "COORDINATOR", "ADMIN");
        return offers.decide(user, id, Boolean.TRUE.equals(req.approve()), req.note());
    }

    /** Deliveries for camp staff. Volunteers see only the last four digits of a donor's phone number. */
    @GetMapping("/deliveries")
    public List<DeliveryView> deliveries(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                         @RequestParam(name = "status", defaultValue = "SCHEDULED") String status) {
        AuthService.requireRole(user, "VOLUNTEER", "COORDINATOR", "ADMIN");
        String wanted = status.toUpperCase();
        List<DeliveryView> list = offers.deliveries(STATUSES.contains(wanted) ? wanted : "SCHEDULED");
        if (user.hasAnyRole("COORDINATOR", "ADMIN")) {
            return list;
        }
        return list.stream().map(d -> new DeliveryView(d.id(), d.donorName(), maskPhone(d.donorPhone()),
                d.donorArea(), d.campName(), d.itemName(), d.unit(), d.quantity(), d.slotStart(), d.slotEnd(),
                d.status(), d.deliveryMode(), d.pickupStatus(), d.partnerId(), d.partnerName(), d.nearMatch(),
                d.neededItemName(), d.pickupWhen())).toList();
    }

    @PostMapping("/deliveries/{id}/received")
    public void received(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                         @PathVariable("id") Long id) {
        AuthService.requireRole(user, "VOLUNTEER", "COORDINATOR", "ADMIN");
        offers.markDelivered(user, id);
    }

    /** The donor cancels their own delivery, or camp staff mark it as not arrived. The need opens again. */
    @PostMapping("/deliveries/{id}/cancel")
    public Map<String, Object> cancel(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                      @PathVariable("id") Long id) {
        offers.release(user, id);
        // The need is open again: donors with this item on standby are asked.
        standby.sweep();
        return Map.of("released", true);
    }

    private static String maskPhone(String phone) {
        if (phone == null || phone.length() < 4) {
            return "";
        }
        return "xxxxxx" + phone.substring(phone.length() - 4);
    }
}
