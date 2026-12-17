package com.amnex.uc61.service;

import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Audit trail: who did what and when. Donor phone numbers are never written in full. */
@Service
public class AuditService {
    private final JdbcClient jdbc;

    public AuditService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void log(String username, String action, String detail) {
        jdbc.sql("INSERT INTO audit_log (username, action, detail) VALUES (?, ?, ?)")
                .param(mask(username)).param(action).param(detail).update();
    }

    /** A donor who signs in by phone has the phone number as username: keep only the last four digits. */
    public static String mask(String username) {
        if (username != null && username.matches("[0-9]{10}")) {
            return "donor-xxxxxx" + username.substring(6);
        }
        return username;
    }

    public List<Map<String, Object>> latest() {
        return jdbc.sql("SELECT id, username, action, detail, to_char(at, 'YYYY-MM-DD HH24:MI:SS') AS at"
                + " FROM audit_log ORDER BY id DESC LIMIT 200").query().listOfRows();
    }
}
