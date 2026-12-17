package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.web.ApiException;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Settings changed from the Admin screen, kept in the database:
 *  - feature switches (turn a feature on or off without a new deployment);
 *  - the connection to the approved AI model;
 *  - the Google Maps key.
 * The AI key is never written in code or in the repository, is never sent back to a browser, and is tied to
 * the address it was saved with: changing the address requires typing the key again.
 */
@Service
public class SettingsService {
    /** Feature switches and whether each one is on when nothing has been saved. */
    private static final Map<String, Boolean> FEATURES = new LinkedHashMap<>();

    static {
        FEATURES.put("nearMatch", true);
        FEATURES.put("pickup", true);
        FEATURES.put("phoneSignIn", true);
        FEATURES.put("volunteerSignup", true);
        FEATURES.put("standby", true);
    }

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final String defaultGoogleKey;

    public SettingsService(JdbcClient jdbc, AuditService audit,
                           @Value("${app.google-maps-key:}") String defaultGoogleKey) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.defaultGoogleKey = defaultGoogleKey == null ? "" : defaultGoogleKey.trim();
    }

    private Map<String, String> load(String prefix) {
        Map<String, String> out = new HashMap<>();
        List<Map<String, Object>> rows = jdbc.sql("SELECT setting_key, setting_value FROM app_setting"
                + " WHERE setting_key LIKE ?").param(prefix + "%").query().listOfRows();
        for (Map<String, Object> row : rows) {
            out.put(String.valueOf(row.get("setting_key")), String.valueOf(row.get("setting_value")));
        }
        return out;
    }

    private void put(String key, String value, String by) {
        jdbc.sql("INSERT INTO app_setting (setting_key, setting_value, updated_by) VALUES (?, ?, ?)"
                        + " ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value,"
                        + " updated_by = EXCLUDED.updated_by, updated_at = now()")
                .param(key).param(value).param(by).update();
    }

    // ---------------------------------------------------------------- feature switches

    public boolean flag(String name) {
        Boolean byDefault = FEATURES.get(name);
        List<String> saved = jdbc.sql("SELECT setting_value FROM app_setting WHERE setting_key = ?")
                .param("feature." + name).query(String.class).list();
        if (saved.isEmpty()) {
            return Boolean.TRUE.equals(byDefault);
        }
        return "true".equals(saved.get(0));
    }

    public Map<String, Object> flags() {
        Map<String, String> saved = load("feature.");
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Boolean> f : FEATURES.entrySet()) {
            String value = saved.get("feature." + f.getKey());
            out.put(f.getKey(), value == null ? f.getValue() : "true".equals(value));
        }
        return out;
    }

    public void saveFlags(CurrentUser user, Map<String, Object> values) {
        if (values == null) {
            return;
        }
        for (String name : FEATURES.keySet()) {
            Object value = values.get(name);
            if (value instanceof Boolean on) {
                put("feature." + name, String.valueOf(on), user.username());
                audit.log(user.username(), "FEATURE_SWITCH", name + " = " + on);
            }
        }
    }

    // ---------------------------------------------------------------- map

    /** The browser key for Google Maps, or empty. Google restricts such a key to the site's own address. */
    public String googleMapsKey() {
        List<String> saved = jdbc.sql("SELECT setting_value FROM app_setting WHERE setting_key = 'map.googleKey'")
                .query(String.class).list();
        return saved.isEmpty() ? defaultGoogleKey : saved.get(0);
    }

    public void saveGoogleMapsKey(CurrentUser user, String key) {
        String value = key == null ? "" : key.trim();
        if (!value.isEmpty() && !value.matches("[A-Za-z0-9_-]{20,120}")) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "This does not look like a Google Maps key");
        }
        put("map.googleKey", value, user.username());
        audit.log(user.username(), "MAP_KEY_SAVED", value.isEmpty() ? "removed" : "saved");
    }

    // ---------------------------------------------------------------- AI model connection

    /** What the AI service needs for a call, or null when nothing was saved in the Admin screen. */
    public Map<String, Object> llmForCalls() {
        Map<String, String> all = load("llm.");
        String base = all.get("llm.baseUrl");
        if (base == null || base.isBlank()) {
            return null;
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("baseUrl", base);
        out.put("model", all.getOrDefault("llm.model", ""));
        out.put("apiKey", all.getOrDefault("llm.apiKey", ""));
        return out;
    }

    /** What the Admin screen may see: never the key itself, only whether one is saved and its last characters. */
    public Map<String, Object> llmStatus() {
        Map<String, String> all = load("llm.");
        String key = all.getOrDefault("llm.apiKey", "");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("savedInApp", all.containsKey("llm.baseUrl"));
        out.put("baseUrl", all.getOrDefault("llm.baseUrl", ""));
        out.put("model", all.getOrDefault("llm.model", ""));
        out.put("keySaved", !key.isEmpty());
        out.put("keyEnding", key.length() >= 12 ? key.substring(key.length() - 4) : "");
        return out;
    }

    public void saveLlm(CurrentUser user, String baseUrl, String model, String apiKey) {
        String url = baseUrl == null ? "" : baseUrl.trim();
        if (url.endsWith("/chat/completions")) {
            url = url.substring(0, url.length() - "/chat/completions".length());
        }
        while (url.endsWith("/")) {
            url = url.substring(0, url.length() - 1);
        }
        if (url.length() > 300 || !url.matches("https?://[A-Za-z0-9.-]+(:[0-9]{2,5})?(/[^\\s]*)?")) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Please paste the service address from the API instructions. It starts with https://");
        }
        String host = url.replaceFirst("https?://", "").toLowerCase();
        if (host.startsWith("169.254.") || host.startsWith("metadata.") || host.startsWith("localhost")
                || host.startsWith("127.") || host.startsWith("database") || host.startsWith("backend")) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "This address is not allowed");
        }
        String name = model == null ? "" : model.trim();
        if (name.isEmpty() || name.length() > 100) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please enter the model name from the API instructions");
        }
        String key = apiKey == null ? "" : apiKey.trim();
        if (key.length() > 500) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "The key is too long");
        }
        Map<String, String> old = load("llm.");
        if (key.isEmpty()) {
            if (!url.equals(old.get("llm.baseUrl"))) {
                throw new ApiException(HttpStatus.BAD_REQUEST,
                        "Please type the key again. A saved key is only used with the address it was saved for.");
            }
            key = old.getOrDefault("llm.apiKey", "");
        }
        put("llm.baseUrl", url, user.username());
        put("llm.model", name, user.username());
        put("llm.apiKey", key, user.username());
        audit.log(user.username(), "AI_CONNECTION_SAVED", name);
    }

    public void clearLlm(CurrentUser user) {
        jdbc.sql("DELETE FROM app_setting WHERE setting_key LIKE 'llm.%'").update();
        audit.log(user.username(), "AI_CONNECTION_REMOVED", null);
    }
}
