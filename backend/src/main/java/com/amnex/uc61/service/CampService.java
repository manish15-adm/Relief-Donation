package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.web.ApiException;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Approval of camp locations that volunteers add. */
@Service
public class CampService {
    private final JdbcClient jdbc;
    private final AuditService audit;
    private final NotificationService notifications;

    public CampService(JdbcClient jdbc, AuditService audit, NotificationService notifications) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.notifications = notifications;
    }

    /**
     * A coordinator or admin approves or rejects a location added by a volunteer. Approved: the camp can
     * receive needs and donors can see it. Rejected (a reason is required): the requests waiting for that
     * location are sent back to the volunteer with the reason. The person who added a location cannot approve
     * it themselves (an admin can).
     */
    @Transactional
    public void decide(CurrentUser user, Long id, boolean approve, String reasonRaw) {
        List<Map<String, Object>> rows = jdbc.sql("SELECT name, added_by FROM camp WHERE id = ?"
                + " AND status = 'PENDING' FOR UPDATE").param(id).query().listOfRows();
        if (rows.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "No location with this number is waiting for approval");
        }
        String name = String.valueOf(rows.get(0).get("name"));
        Number addedBy = (Number) rows.get(0).get("added_by");
        if (addedBy != null && addedBy.longValue() == user.id().longValue() && !user.hasAnyRole("ADMIN")) {
            throw new ApiException(HttpStatus.FORBIDDEN,
                    "A location must be approved by someone other than the person who added it");
        }
        String reason = reasonRaw == null ? "" : reasonRaw.replaceAll("[\\p{Cntrl}<>]", " ").trim();
        if (reason.length() > 300) {
            reason = reason.substring(0, 300);
        }
        if (!approve && reason.length() < 5) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please give a reason for rejecting this location");
        }
        jdbc.sql("UPDATE camp SET status = ?, decided_by = ?, decided_at = now(), reject_reason = ? WHERE id = ?")
                .param(approve ? "VERIFIED" : "REJECTED").param(user.id()).param(approve ? null : reason)
                .param(id).update();
        if (!approve) {
            jdbc.sql("UPDATE need SET status = 'REJECTED', verified_by = ?, verified_at = now(), reject_reason = ?"
                            + " WHERE camp_id = ? AND status = 'PENDING'")
                    .param(user.id()).param("The camp location was not approved: " + reason).param(id).update();
        }
        if (addedBy != null) {
            notifications.toUser(addedBy.longValue(), "NEED", approve
                    ? "Your new location " + name + " is approved. Requests for it can now be verified and shown"
                    + " to donors."
                    : "Your new location " + name + " was not approved: " + reason, "post-need");
        }
        audit.log(user.username(), approve ? "CAMP_VERIFIED" : "CAMP_REJECTED",
                name + (approve ? "" : ": " + reason));
    }
}
