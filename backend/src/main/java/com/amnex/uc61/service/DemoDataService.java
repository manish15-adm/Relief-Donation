package com.amnex.uc61.service;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import com.amnex.uc61.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.transaction.annotation.Transactional;

/** Synthetic sample needs, and a reset so the demo can be rehearsed again and again. */
@Service
public class DemoDataService {
    private final JdbcClient jdbc;
    // Only the ephemeral CI stack can opt in; this is off in normal deployments.
    @Value("${RELIEFMATCH_CI_RESET:false}") private boolean ciReset;
    @Value("${app.show-demo-password:false}") private boolean demoMode;

    public DemoDataService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Background needs at Camps D and E, plus biscuits at Camp A. Other needs are posted live in the demo. */
    @Transactional
    public void loadSampleNeeds() {
        addVerified("Camp D - Bhuj Town Hall", "DRINKING_WATER", 500, "HIGH");
        addVerified("Camp D - Bhuj Town Hall", "TARPAULIN", 60, "MEDIUM");
        addVerified("Camp E - Rajkot Race Course", "RICE", 300, "MEDIUM");
        addVerified("Camp E - Rajkot Race Course", "FIRST_AID", 40, "HIGH");
        addVerified("Camp E - Rajkot Race Course", "SWEATERS", 120, "MEDIUM");
        addVerified("Camp A - Vasna Relief Shelter", "BISCUITS", 200, "MEDIUM");
    }

    /**
     * Back to the starting point: removes needs, offers, messages, photos, camps added by volunteers, danger zones added by staff and every
     * account that was not part of the starting data. Settings (AI connection, feature switches) are kept.
     */
    @Transactional
    public void reset() {
        jdbc.sql("LOCK TABLE app_user IN SHARE ROW EXCLUSIVE MODE").update();
        int nonDemo = jdbc.sql("SELECT count(*) FROM app_user WHERE created_via IS DISTINCT FROM 'SEED'").query(Integer.class).single();
        if(!(ciReset && demoMode)) throw new ApiException(HttpStatus.CONFLICT,"Reset is disabled to preserve donation history and audit records. Only a separate disposable CI test database may reset.");
        jdbc.sql("DELETE FROM notification").update();
        jdbc.sql("DELETE FROM stored_file").update();
        jdbc.sql("DELETE FROM standby").update();
        jdbc.sql("DELETE FROM allocation").update();
        jdbc.sql("DELETE FROM offer_line").update();
        jdbc.sql("DELETE FROM offer").update();
        jdbc.sql("DELETE FROM need").update();
        jdbc.sql("DELETE FROM camp WHERE added_by IS NOT NULL").update();
        jdbc.sql("DELETE FROM danger_zone WHERE created_by IS NOT NULL").update();
        jdbc.sql("UPDATE danger_zone SET active = TRUE, closed_at = NULL, level = CASE name"
                + " WHEN 'Tapi river flood belt, Surat' THEN 'SEVERE' WHEN 'Kutch coast cyclone alert' THEN 'WARNING'"
                + " WHEN 'Narmada flood belt, Bharuch' THEN 'WARNING' ELSE 'WATCH' END").update();
        jdbc.sql("DELETE FROM auth_token WHERE user_id IN (SELECT id FROM app_user WHERE created_via <> 'SEED')")
                .update();
        jdbc.sql("DELETE FROM app_user WHERE created_via <> 'SEED'").update();
        jdbc.sql("UPDATE app_user SET active = TRUE, approval = 'APPROVED' WHERE created_via = 'SEED'").update();
        loadSampleNeeds();
    }

    private void addVerified(String camp, String item, int qty, String priority) {
        jdbc.sql("INSERT INTO need (camp_id, item_code, quantity, requested_quantity, priority, status, note,"
                        + " verified_at, verify_method)"
                        + " SELECT id, ?, ?, ?, ?, 'VERIFIED', 'Sample need (synthetic)', now(), 'CAMP_RECORDS'"
                        + " FROM camp WHERE name = ?")
                .param(item).param(qty).param(qty).param(priority).param(camp).update();
    }
}
