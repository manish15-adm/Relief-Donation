package com.amnex.uc61.config;

import com.amnex.uc61.security.PasswordHasher;
import com.amnex.uc61.service.DemoDataService;
import com.amnex.uc61.service.TransportService;
import com.amnex.uc61.service.AuditService;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.stereotype.Component;

/**
 * Runs once at start-up: creates or upgrades the tables, loads the item list, camps and transport partners,
 * creates the starting users and the sample needs.
 *
 * Demo mode (SHOW_DEMO_PASSWORD=true): the starting users share the DEMO_PASSWORD and it is shown on the
 * sign-in page. For real use, switch demo mode off: the starting users then keep whatever password they set.
 */
@Component
public class DataSeeder implements CommandLineRunner {
    private static final Logger log = LoggerFactory.getLogger(DataSeeder.class);

    private final DataSource dataSource;
    private final JdbcClient jdbc;
    private final DemoDataService demoData;
    private final TransportService transport;
    private final AuditService audit;
    private final String demoPassword;
    private final boolean demoMode;

    public DataSeeder(DataSource dataSource, JdbcClient jdbc, DemoDataService demoData, TransportService transport, AuditService audit,
                      @Value("${app.demo-password:}") String demoPassword,
                      @Value("${app.show-demo-password:false}") boolean demoMode,
                      @Value("${RELIEFMATCH_CI_RESET:false}") boolean isolatedCi) {
        this.dataSource = dataSource;
        this.jdbc = jdbc;
        this.demoData = demoData;
        this.transport = transport;
        this.audit=audit;
        this.demoPassword = demoPassword;
        this.demoMode = demoMode && isolatedCi;
    }

    @Override
    public void run(String... args) {
        ResourceDatabasePopulator populator = new ResourceDatabasePopulator(
                new ClassPathResource("schema.sql"), new ClassPathResource("tracking-v08.sql"), new ClassPathResource("data.sql"));
        populator.setSqlScriptEncoding(StandardCharsets.UTF_8.name());
        populator.execute(dataSource);

        // Sign-in tokens are now stored as fingerprints (64 characters). Older or expired ones are removed.
        jdbc.sql("DELETE FROM auth_token WHERE length(token) <> 64 OR expires_at < now()").update();

        String password = demoPassword;
        if (password == null || password.isBlank()) {
            byte[] b = new byte[9];
            new SecureRandom().nextBytes(b);
            password = java.util.HexFormat.of().formatHex(b);
            log.warn("DEMO_PASSWORD is not set. Password of the starting users for this run: {}", password);
        }
        // Synthetic people. Phone numbers are placeholders, not real numbers.
        seed("donor1", "DONOR", "Ravi Shah", null, false, password,
                "98XXX XX201", "Ahmedabad - Paldi", "12 Sample Society, Paldi (synthetic address)", 23.0120, 72.5620);
        seed("corporate1", "DONOR", "Sunrise Textiles CSR", "Sunrise Textiles Ltd (synthetic)", true, password,
                "98XXX XX202", "Ahmedabad - Naroda", "Plot 7, Sample Industrial Estate, Naroda (synthetic)",
                23.0700, 72.6500);
        seed("volunteer1", "VOLUNTEER", "Meena Patel", "Seva Trust (synthetic)", false, password,
                "98XXX XX203", "Ahmedabad - Paldi", "Seva Trust office, Paldi (synthetic)", 23.0120, 72.5620);
        seed("coordinator1", "COORDINATOR", "Arjun Desai", "District Relief Cell", false, password,
                "98XXX XX204", "Gandhinagar - Sector 21", "District Relief Cell (synthetic)", 23.2300, 72.6500);
        seed("transport1", "TRANSPORT", "Imran Pathan", "Gujarat Relief Logistics (synthetic)", false, password,
                "98XXX XX301", "Ahmedabad - Naroda", "Transport yard, Naroda (synthetic)", 23.0700, 72.6500);
        seed("admin", "ADMIN", "System Admin", "District Relief Cell", false, password,
                "98XXX XX205", "Gandhinagar - Sector 21", "District Relief Cell (synthetic)", 23.2300, 72.6500);
        jdbc.sql("UPDATE app_user SET partner_id = (SELECT id FROM transport_partner"
                + " WHERE name = 'Gujarat Relief Logistics (synthetic)') WHERE username = 'transport1'").update();

        Integer needs = jdbc.sql("SELECT count(*) FROM need").query(Integer.class).single();
        if (needs == 0) {
            demoData.loadSampleNeeds();
        }
        transport.recoverUnstaffedRequests();
        audit.backfillReceipts();
        jdbc.sql("UPDATE relief_load_test SET status='INTERRUPTED',finished_at=now(),failure_detail='Backend restarted' WHERE status='RUNNING'").update();
        log.info("UC61 backend ready. Demo mode: {}", demoMode);
    }

    private void seed(String username, String role, String name, String organisation, boolean corporate,
                      String password, String phone, String area, String address, double lat, double lon) {
        Integer exists = jdbc.sql("SELECT count(*) FROM app_user WHERE username = ?")
                .param(username).query(Integer.class).single();
        if (exists == 0) {
            jdbc.sql("INSERT INTO app_user (username, password_hash, role, display_name, organisation,"
                            + " is_corporate, phone, area_name, address, lat, lon, created_via)"
                            + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SEED')")
                    .param(username).param(PasswordHasher.hash(password)).param(role).param(name)
                    .param(organisation).param(corporate).param(phone).param(area).param(address)
                    .param(lat).param(lon).update();
            return;
        }
        // An existing database from an earlier version: fill in contact details that are still empty.
        jdbc.sql("UPDATE app_user SET phone = COALESCE(phone, ?), area_name = COALESCE(area_name, ?),"
                        + " address = COALESCE(address, ?), lat = COALESCE(lat, ?), lon = COALESCE(lon, ?)"
                        + " WHERE username = ?")
                .param(phone).param(area).param(address).param(lat).param(lon).param(username).update();
        if (demoMode) {
            // Shared demo accounts always follow the DEMO_PASSWORD setting.
            jdbc.sql("UPDATE app_user SET password_hash = ?, password_changed = FALSE WHERE username = ?")
                    .param(PasswordHasher.hash(password)).param(username).update();
        } else if (demoPassword != null && !demoPassword.isBlank()) {
            // Only an explicitly configured bootstrap password can update unchanged starting accounts.
            jdbc.sql("UPDATE app_user SET password_hash = ? WHERE username = ? AND NOT password_changed")
                    .param(PasswordHasher.hash(password)).param(username).update();
        }
    }
}
