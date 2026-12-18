package com.amnex.uc61.security;

import com.amnex.uc61.service.AuditService;
import com.amnex.uc61.service.NotificationService;
import com.amnex.uc61.service.SettingsService;
import com.amnex.uc61.web.ApiException;
import com.amnex.uc61.web.Dto.LocationRequest;
import com.amnex.uc61.web.Dto.ProfileRequest;
import com.amnex.uc61.web.Dto.RegisterRequest;
import com.amnex.uc61.web.Dto.UserRequest;
import com.amnex.uc61.web.Dto.UserView;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.Year;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sign-in, accounts and permission checks.
 *
 * Security measures kept in one place:
 *  - passwords are stored only as salted PBKDF2 hashes;
 *  - sign-in tokens are random, expire after 12 hours and are stored only as SHA-256 fingerprints;
 *  - five wrong passwords for one account lock that account's sign-in for 10 minutes;
 *  - an account that is switched off, or a registration that is not yet approved, cannot sign in;
 *  - every permission is checked on the server with requireRole.
 */
@Service
public class AuthService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final int MAX_FAILURES = 5;
    private static final long WINDOW_MS = 10 * 60 * 1000L;
    /** Upper limit for new accounts in 10 minutes: generous for a real emergency, but stops endless sign-ups. */
    private static final int MAX_SIGNUPS_PER_WINDOW = 5000;
    private static final Set<String> ROLES = Set.of("DONOR", "VOLUNTEER", "COORDINATOR", "ADMIN", "TRANSPORT");
    private static final String USERNAME_PATTERN = "[a-z][a-z0-9._-]{2,29}";
    private static final String DUMMY_HASH = PasswordHasher.hash("no-such-user");
    private static final String USER_COLUMNS =
            "u.id, u.username, u.role, u.display_name, u.organisation, u.is_corporate, u.phone, u.area_name,"
            + " u.address, u.lat, u.lon,"
            + " (COALESCE(u.phone, '') <> '' AND COALESCE(u.area_name, '') <> '') AS profile_complete,"
            + " u.created_via, u.partner_id";
    private static final String USER_LIST =
            "SELECT u.id, u.username, u.role, u.display_name, u.organisation, u.phone, u.area_name, u.active,"
            + " u.approval, u.created_via, to_char(u.created_at, 'DD Mon YYYY') AS created_at,"
            + " to_char(u.last_login_at, 'DD Mon HH24:MI') AS last_login_at,"
            + " (SELECT count(*) FROM offer o WHERE o.donor_id = u.id)::int AS offers, p.name AS partner_name"
            + " FROM app_user u LEFT JOIN transport_partner p ON p.id = u.partner_id ";

    private final JdbcClient jdbc;
    private final AuditService audit;
    private final NotificationService notifications;
    private final SettingsService settings;
    private final boolean demoMode;
    private final Map<String, long[]> failures = new ConcurrentHashMap<>();
    private final ArrayDeque<Long> signups = new ArrayDeque<>();

    public AuthService(JdbcClient jdbc, AuditService audit, NotificationService notifications,
                       SettingsService settings, @Value("${app.show-demo-password:false}") boolean demoMode,
                       @Value("${RELIEFMATCH_CI_RESET:false}") boolean isolatedCi) {
        this.jdbc = jdbc;
        this.audit = audit;
        this.notifications = notifications;
        this.settings = settings;
        this.demoMode = demoMode && isolatedCi;
    }

    public record LoginResult(String token, CurrentUser user, Boolean created) {
    }

    // ---------------------------------------------------------------- sign-in

    public LoginResult login(String username, String password, String expectedRole) {
        if (expectedRole != null && !ROLES.contains(expectedRole)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Choose a valid sign-in option");
        }
        String name = loginName(username);
        if (name.isEmpty() || name.length() > 60 || password == null || password.isEmpty()
                || password.length() > 200) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Wrong username or password");
        }
        checkThrottle(name);
        List<Map<String, Object>> rows = jdbc.sql("SELECT id, password_hash, role, active, approval FROM app_user"
                + " WHERE username = ?").param(name).query().listOfRows();
        // The same amount of work is done whether or not the account exists.
        String hash = rows.isEmpty() ? DUMMY_HASH : (String) rows.get(0).get("password_hash");
        boolean matches = PasswordHasher.matches(password, hash);
        if (rows.isEmpty() || !matches) {
            recordFailure(name);
            audit.log(name, "LOGIN_FAILED", null);
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Wrong username or password");
        }
        requireUsable(rows.get(0));
        failures.remove(name);
        if (expectedRole != null && !expectedRole.equals(rows.get(0).get("role"))) {
            audit.log(name, "LOGIN_ROLE_MISMATCH", "Selected " + expectedRole);
            throw new ApiException(HttpStatus.FORBIDDEN, "Use the sign-in option for your account type.");
        }
        return issue(((Number) rows.get(0).get("id")).longValue(), name, null);
    }

    /** A donor must explicitly register. Returning donors authenticate against their existing account ID. */
    @Transactional
    public LoginResult donorSignIn(String phoneRaw, String nameRaw, String secret, String mode) {
        if (!settings.flag("phoneSignIn")) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Sign-in with a mobile number is switched off");
        }
        String phone = normalisePhone(phoneRaw);
        boolean registering = "register".equalsIgnoreCase(mode);
        checkThrottle(phone);
        if (registering) lockDonorPhone(phone);
        List<Map<String,Object>> rows = donorRows(phone);
        if (registering) {
            if (!rows.isEmpty()) throw new ApiException(HttpStatus.CONFLICT,
                    "This mobile number already has a donor account. Choose Log in instead.");
            String name = clean(nameRaw,60);
            if(name.length()<2) throw new ApiException(HttpStatus.BAD_REQUEST,"Please enter your full name");
            checkNewPassword(secret);
            countSignup();
            Long id = jdbc.sql("INSERT INTO app_user (username, password_hash, role, display_name, phone,"
                    + " created_via, password_changed) VALUES (?, ?, 'DONOR', ?, ?, 'PHONE', TRUE)"
                    + " ON CONFLICT (username) DO NOTHING RETURNING id")
                    .param(phone).param(PasswordHasher.hash(secret)).param(name).param(phone)
                    .query(Long.class).optional().orElse(null);
            if(id==null) throw new ApiException(HttpStatus.CONFLICT,"This mobile number is already in use. Choose Log in.");
            notifications.toUser(id,"WELCOME","Welcome to ReliefMatch. Your donations are saved to this account. Use your mobile number and password to log in again.","my-offers");
            audit.log(phone,"DONOR_REGISTERED",null);
            return issue(id,phone,Boolean.TRUE);
        }
        if(rows.size()>1) throw new ApiException(HttpStatus.CONFLICT,
                "More than one donor account has this number. Enter your donor username instead or contact the help desk.");
        if(secret==null||secret.isEmpty()||secret.length()>200) throw new ApiException(HttpStatus.BAD_REQUEST,"Enter your password");
        String hash=rows.isEmpty()?DUMMY_HASH:(String)rows.get(0).get("password_hash");
        if(!PasswordHasher.matches(secret,hash)||rows.isEmpty()){
            recordFailure(phone);
            audit.log(phone,"LOGIN_FAILED",null);
            throw new ApiException(HttpStatus.UNAUTHORIZED,"Mobile number or password is incorrect. New donors can choose Create account.");
        }
        requireUsable(rows.get(0));
        failures.remove(phone);
        return issue(((Number)rows.get(0).get("id")).longValue(),(String)rows.get(0).get("username"),Boolean.FALSE);
    }

    // Serialize registrations and donor phone changes across application instances. Existing legacy duplicates
    // are deliberately not merged or deleted; all new registrations must be unique.
    private void lockDonorPhone(String phone) {
        jdbc.sql("SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(?,81))").param(phone).query(Integer.class).single();
    }
    private List<Map<String,Object>> donorRows(String phone) {
        return jdbc.sql("SELECT id, username, password_hash, active, approval FROM app_user WHERE role='DONOR'"
                + " AND (username = ? OR regexp_replace(COALESCE(phone,''),'[^0-9]','','g') IN (?, ?, ?)) ORDER BY id")
                .param(phone).param(phone).param("91"+phone).param("0"+phone).query().listOfRows();
    }
    private void checkDonorPhoneAvailable(String phone, Long self) {
        lockDonorPhone(phone);
        if(donorRows(phone).stream().anyMatch(row -> self==null || ((Number)row.get("id")).longValue()!=self.longValue()))
            throw new ApiException(HttpStatus.CONFLICT,"This mobile number already has a donor account. Use the original account.");
    }

    /** The roles a person can ask for themselves. Donors need no approval; admins are added by an admin. */
    private static final Map<String, String> SELF_ROLES = Map.of("VOLUNTEER", "volunteer",
            "TRANSPORT", "transport partner", "COORDINATOR", "relief coordinator");

    /**
     * A volunteer, a transport partner or a relief coordinator asks for an account. It cannot be used until
     * an administrator approves it. (Donors do not register: they sign in with their mobile number.)
     */
    public Map<String, Object> register(RegisterRequest req) {
        if (req == null || !settings.flag("volunteerSignup")) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Registration is switched off");
        }
        String role = req.role() == null || req.role().isBlank() ? "VOLUNTEER" : req.role().trim().toUpperCase();
        if (!SELF_ROLES.containsKey(role)) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Please choose what you register as: volunteer, transport partner or relief coordinator");
        }
        String name = clean(req.displayName(), 60);
        if (name.length() < 2) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please enter your full name");
        }
        String username = checkUsername(req.username());
        checkNewPassword(req.password());
        String phone = normalisePhone(req.phone());
        String organisation = clean(req.organisation(), 80);
        Long partnerId = null;
        if (role.equals("TRANSPORT")) {
            partnerId = req.partnerId();
            List<String> partner = partnerId == null ? List.of() : jdbc.sql("SELECT name FROM transport_partner"
                    + " WHERE id = ? AND active").param(partnerId).query(String.class).list();
            if (partner.isEmpty()) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose the transport partner you work for");
            }
            if (organisation.length() < 2) {
                organisation = partner.get(0);
            }
        } else if (organisation.length() < 2) {
            throw new ApiException(HttpStatus.BAD_REQUEST, role.equals("COORDINATOR")
                    ? "Please enter the office or department you work for"
                    : "Please enter the NGO or group you work with");
        }
        String area = clean(req.areaName(), 80);
        if (area.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose the area you work in");
        }
        countSignup();
        Long id = jdbc.sql("INSERT INTO app_user (username, password_hash, role, display_name, organisation, phone,"
                        + " area_name, lat, lon, active, password_changed, created_via, approval, partner_id)"
                        + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, TRUE, 'SELF', 'PENDING', ?)"
                        + " ON CONFLICT (username) DO NOTHING RETURNING id")
                .param(username).param(PasswordHasher.hash(req.password())).param(role).param(name)
                .param(organisation).param(phone).param(area)
                .param(insideIndia(req.lat(), req.lon()) ? req.lat() : null)
                .param(insideIndia(req.lat(), req.lon()) ? req.lon() : null).param(partnerId)
                .query(Long.class).optional().orElse(null);
        if (id == null) {
            throw new ApiException(HttpStatus.CONFLICT, "This username is already taken. Please choose another.");
        }
        notifications.toRole("ADMIN", "APPROVAL", "New " + SELF_ROLES.get(role) + " registration waiting for your"
                + " approval: " + name + " (" + organisation + ", " + area + ")", "users");
        audit.log(username, role + "_REGISTERED", organisation);
        return Map.of("registered", true, "message", "Thank you, " + name + ". An administrator will check your"
                + " registration. You can sign in as soon as it is approved.");
    }

    /** Names of the transport partners, for the registration form. */
    public List<Map<String, Object>> partnerNames() {
        return jdbc.sql("SELECT id, name, districts FROM transport_partner WHERE active ORDER BY name")
                .query().listOfRows();
    }

    /**
     * Saves the person's live position (sent by the app when the device allows it). The area name is filled
     * in from it, so nobody has to pick their area by hand.
     */
    public CurrentUser saveLocation(CurrentUser user, LocationRequest req) {
        if (req == null || !insideIndia(req.lat(), req.lon())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "The location must be inside India");
        }
        String area = clean(req.areaName(), 80);
        jdbc.sql("UPDATE app_user SET lat = ?, lon = ?, located_at = now(),"
                        + " area_name = CASE WHEN ? = '' THEN area_name ELSE ? END WHERE id = ?")
                .param(Math.round(req.lat() * 1e5) / 1e5).param(Math.round(req.lon() * 1e5) / 1e5)
                .param(area).param(area).param(user.id()).update();
        return byId(user.id());
    }

    private LoginResult issue(long userId, String username, Boolean created) {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        jdbc.sql("INSERT INTO auth_token (token, user_id, expires_at) VALUES (?, ?, ?)")
                .param(Digests.sha256Hex(token)).param(userId)
                .param(Timestamp.valueOf(LocalDateTime.now().plusHours(12))).update();
        jdbc.sql("UPDATE app_user SET last_login_at = now() WHERE id = ?").param(userId).update();
        audit.log(username, "LOGIN", null);
        return new LoginResult(token, findByToken(token), created);
    }

    public CurrentUser findByToken(String token) {
        if (token == null || token.isEmpty() || token.length() > 200) {
            return null;
        }
        List<CurrentUser> users = jdbc.sql("SELECT " + USER_COLUMNS
                        + " FROM auth_token t JOIN app_user u ON u.id = t.user_id"
                        + " WHERE t.token = ? AND t.expires_at > now() AND u.active")
                .param(Digests.sha256Hex(token)).query(CurrentUser.class).list();
        return users.isEmpty() ? null : users.get(0);
    }

    public CurrentUser byId(Long id) {
        return jdbc.sql("SELECT " + USER_COLUMNS + " FROM app_user u WHERE u.id = ?").param(id)
                .query(CurrentUser.class).single();
    }

    public void logout(String token) {
        jdbc.sql("DELETE FROM auth_token WHERE token = ? OR expires_at < now()")
                .param(Digests.sha256Hex(token == null ? "" : token)).update();
    }

    // ---------------------------------------------------------------- my account

    /** Contact details, so that camps and coordinators can reach the person. */
    @Transactional
    public CurrentUser updateProfile(CurrentUser user, ProfileRequest req) {
        if (req == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Details are required");
        }
        String name = clean(req.displayName(), 60);
        if (name.length() < 2) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please enter your name");
        }
        String phone = user.phone();
        boolean phoneIsUsername = "PHONE".equals(user.createdVia());
        String given = req.phone() == null ? "" : req.phone().trim();
        if (!phoneIsUsername && !given.equals(phone == null ? "" : phone)) {
            phone = normalisePhone(given);
        }
        if (phone == null || phone.isBlank()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please enter a 10-digit mobile number");
        }
        String area = clean(req.areaName(), 80);
        if (area.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose your area");
        }
        if ("DONOR".equals(user.role()) && !java.util.Objects.equals(phone,user.phone())) checkDonorPhoneAvailable(phone,user.id());
        boolean hasPoint = insideIndia(req.lat(), req.lon());
        jdbc.sql("UPDATE app_user SET display_name = ?, phone = ?, area_name = ?, address = ?, lat = ?, lon = ?"
                        + " WHERE id = ?")
                .param(name).param(phone).param(area).param(clean(req.address(), 200))
                .param(hasPoint ? req.lat() : null).param(hasPoint ? req.lon() : null).param(user.id()).update();
        audit.log(user.username(), "PROFILE_UPDATED", null);
        return byId(user.id());
    }

    public void changePassword(CurrentUser user, String currentToken, String current, String next) {
        boolean seed = "SEED".equals(user.createdVia());
        if (seed && demoMode) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "This is a shared demo account, so its password cannot"
                    + " be changed while demo mode is on.");
        }
        checkThrottle(user.username());
        String hash = jdbc.sql("SELECT password_hash FROM app_user WHERE id = ?").param(user.id())
                .query(String.class).single();
        if (current == null || !PasswordHasher.matches(current, hash)) {
            recordFailure(user.username());
            throw new ApiException(HttpStatus.BAD_REQUEST, "The current password is not correct");
        }
        checkNewPassword(next);
        if (next.equals(current)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "The new password must be different from the old one");
        }
        jdbc.sql("UPDATE app_user SET password_hash = ?, password_changed = TRUE WHERE id = ?")
                .param(PasswordHasher.hash(next)).param(user.id()).update();
        // Sign out every other device of this user.
        jdbc.sql("DELETE FROM auth_token WHERE user_id = ? AND token <> ?")
                .param(user.id()).param(Digests.sha256Hex(currentToken == null ? "" : currentToken)).update();
        audit.log(user.username(), "PASSWORD_CHANGED", null);
    }

    // ---------------------------------------------------------------- user administration

    public List<UserView> users() {
        return jdbc.sql(USER_LIST + "ORDER BY (u.approval = 'PENDING') DESC, CASE u.role WHEN 'ADMIN' THEN 1"
                        + " WHEN 'COORDINATOR' THEN 2 WHEN 'VOLUNTEER' THEN 3 WHEN 'TRANSPORT' THEN 4 ELSE 5 END,"
                        + " u.display_name LIMIT 1000")
                .query(UserView.class).list();
    }

    @Transactional
    public UserView addUser(CurrentUser admin, UserRequest req) {
        if (req == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "User details are required");
        }
        String username = checkUsername(req.username());
        String name = clean(req.displayName(), 60);
        if (name.length() < 2) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please enter the person's name");
        }
        String role = req.role() == null ? "" : req.role().trim().toUpperCase();
        if (!ROLES.contains(role)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose a role");
        }
        checkNewPassword(req.password());
        String phone = req.phone() == null || req.phone().isBlank() ? null : normalisePhone(req.phone());
        if ("DONOR".equals(role) && phone != null) checkDonorPhoneAvailable(phone,null);
        Long partnerId = null;
        if (role.equals("TRANSPORT")) {
            partnerId = req.partnerId();
            Integer found = partnerId == null ? 0 : jdbc.sql("SELECT count(*) FROM transport_partner WHERE id = ?")
                    .param(partnerId).query(Integer.class).single();
            if (found == 0) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose the transport partner this person"
                        + " works for");
            }
        }
        Long id = jdbc.sql("INSERT INTO app_user (username, password_hash, role, display_name, organisation, phone,"
                        + " created_via, partner_id, approved_by, approved_at)"
                        + " VALUES (?, ?, ?, ?, ?, ?, 'ADMIN', ?, ?, now())"
                        + " ON CONFLICT (username) DO NOTHING RETURNING id")
                .param(username).param(PasswordHasher.hash(req.password())).param(role).param(name)
                .param(clean(req.organisation(), 80)).param(phone).param(partnerId).param(admin.id())
                .query(Long.class).optional().orElse(null);
        if (id == null) {
            throw new ApiException(HttpStatus.CONFLICT, "This username is already taken");
        }
        audit.log(admin.username(), "USER_ADDED", username + " (" + role + ")");
        return jdbc.sql(USER_LIST + "WHERE u.id = ?").param(id).query(UserView.class).single();
    }

    /** Switches an account on or off. Switching off also signs the person out everywhere. */
    public void setActive(CurrentUser admin, Long id, boolean active) {
        if (id == null || id.equals(admin.id())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "You cannot switch off your own account");
        }
        Map<String, Object> row = userRow(id);
        if ("PENDING".equals(row.get("approval"))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Approve or reject this registration first");
        }
        jdbc.sql("UPDATE app_user SET active = ? WHERE id = ?").param(active).param(id).update();
        if (!active) {
            jdbc.sql("DELETE FROM auth_token WHERE user_id = ?").param(id).update();
        }
        audit.log(admin.username(), active ? "USER_SWITCHED_ON" : "USER_SWITCHED_OFF",
                String.valueOf(row.get("username")));
    }

    /** Approves or rejects a volunteer's registration. */
    public void decideRegistration(CurrentUser admin, Long id, boolean approve) {
        Map<String, Object> row = userRow(id);
        if (!"PENDING".equals(row.get("approval"))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "This registration has already been decided");
        }
        jdbc.sql("UPDATE app_user SET approval = ?, active = ?, approved_by = ?, approved_at = now() WHERE id = ?")
                .param(approve ? "APPROVED" : "REJECTED").param(approve).param(admin.id()).param(id).update();
        if (approve) {
            String role = String.valueOf(row.get("role"));
            notifications.toUser(id, "WELCOME", role.equals("TRANSPORT")
                    ? "Your registration is approved. Pickup requests for your transport partner appear under"
                    + " Pickups." : role.equals("COORDINATOR")
                    ? "Your registration is approved. Requests waiting for verification appear under Verify."
                    : "Your volunteer registration is approved. You can now post what your camp needs. Attach a"
                    + " proof photo with every request.", role.equals("TRANSPORT") ? "pickups"
                    : role.equals("COORDINATOR") ? "verify" : "post-need");
        }
        audit.log(admin.username(), approve ? "REGISTRATION_APPROVED" : "REGISTRATION_REJECTED",
                String.valueOf(row.get("username")));
    }

    private Map<String, Object> userRow(Long id) {
        List<Map<String, Object>> rows = jdbc.sql("SELECT username, approval, role FROM app_user WHERE id = ?")
                .param(id).query().listOfRows();
        if (rows.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "User not found");
        }
        return rows.get(0);
    }

    // ---------------------------------------------------------------- checks

    /** Server-side permission check: stops the request unless the user has one of the roles. */
    public static void requireRole(CurrentUser user, String... roles) {
        if (user == null || !user.hasAnyRole(roles)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "You are not allowed to do this");
        }
    }

    /** Accepts 98765 43210, +91 98765 43210 or 098765 43210 and returns the 10 digits. */
    public static String normalisePhone(String raw) {
        String digits = raw == null ? "" : raw.replaceAll("[^0-9]", "");
        if (digits.length() == 12 && digits.startsWith("91")) {
            digits = digits.substring(2);
        }
        if (digits.length() == 11 && digits.startsWith("0")) {
            digits = digits.substring(1);
        }
        if (!digits.matches("[6-9][0-9]{9}")) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please enter a 10-digit mobile number");
        }
        return digits;
    }

    /** What the person typed in the username box. A mobile number may be typed with spaces or +91. */
    static String loginName(String raw) {
        String name = raw == null ? "" : raw.trim().toLowerCase();
        if (name.matches("\\+?[0-9][0-9 -]{8,16}")) {
            String digits = name.replaceAll("[^0-9]", "");
            if (digits.length() == 12 && digits.startsWith("91")) {
                digits = digits.substring(2);
            }
            if (digits.length() == 11 && digits.startsWith("0")) {
                digits = digits.substring(1);
            }
            return digits;
        }
        return name;
    }

    private static String checkUsername(String raw) {
        String username = raw == null ? "" : raw.trim().toLowerCase();
        if (!username.matches(USERNAME_PATTERN)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "The username must be 3 to 30 characters, start with a"
                    + " letter and use only letters, numbers, dot, dash or underscore");
        }
        return username;
    }

    private static void checkNewPassword(String password) {
        if (password == null || password.length() < 8 || password.length() > 100) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose a password with at least 8 characters");
        }
    }

    private static void requireUsable(Map<String, Object> row) {
        if (Boolean.TRUE.equals(row.get("active"))) {
            return;
        }
        String approval = String.valueOf(row.get("approval"));
        if ("PENDING".equals(approval)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Your registration is waiting for the administrator's"
                    + " approval. You can sign in as soon as it is approved.");
        }
        if ("REJECTED".equals(approval)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Your registration was not approved. Please contact the"
                    + " relief coordinator.");
        }
        throw new ApiException(HttpStatus.FORBIDDEN, "This account has been switched off. Please contact the"
                + " relief coordinator.");
    }

    private static boolean insideIndia(Double lat, Double lon) {
        return lat != null && lon != null && lat >= 6 && lat <= 38 && lon >= 68 && lon <= 98;
    }

    private static String clean(String value, int max) {
        if (value == null) {
            return "";
        }
        String v = value.replaceAll("[\\p{Cntrl}<>]", " ").trim();
        return v.length() > max ? v.substring(0, max) : v;
    }

    private void checkThrottle(String key) {
        long[] f = failures.get(key);
        if (f != null && f[0] >= MAX_FAILURES && System.currentTimeMillis() - f[1] < WINDOW_MS) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many wrong attempts. Please wait 10 minutes and try again.");
        }
    }

    private void recordFailure(String key) {
        long now = System.currentTimeMillis();
        if (failures.size() > 20000) {
            failures.entrySet().removeIf(e -> now - e.getValue()[1] >= WINDOW_MS);
        }
        failures.compute(key, (k, f) -> f == null || now - f[1] >= WINDOW_MS
                ? new long[] {1, now} : new long[] {f[0] + 1, f[1]});
    }

    private void countSignup() {
        long now = System.currentTimeMillis();
        synchronized (signups) {
            while (!signups.isEmpty() && now - signups.peekFirst() >= WINDOW_MS) {
                signups.pollFirst();
            }
            if (signups.size() >= MAX_SIGNUPS_PER_WINDOW) {
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS,
                        "Too many new registrations right now. Please try again in a few minutes.");
            }
            signups.addLast(now);
        }
    }
}
