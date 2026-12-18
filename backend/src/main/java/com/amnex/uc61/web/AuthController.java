package com.amnex.uc61.web;

import com.amnex.uc61.security.AuthService;
import com.amnex.uc61.security.AuthService.LoginResult;
import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.service.NotificationService;
import com.amnex.uc61.service.SettingsService;
import com.amnex.uc61.web.Dto.DonorRequest;
import com.amnex.uc61.web.Dto.LocationRequest;
import com.amnex.uc61.web.Dto.LoginRequest;
import com.amnex.uc61.web.Dto.PasswordRequest;
import com.amnex.uc61.web.Dto.ProfileRequest;
import com.amnex.uc61.web.Dto.RegisterRequest;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Sign-in, registration and the signed-in person's own account. */
@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private final AuthService authService;
    private final NotificationService notifications;
    private final SettingsService settings;
    private final String demoPassword;
    private final boolean demoMode;

    public AuthController(AuthService authService, NotificationService notifications, SettingsService settings,
                          @Value("${app.demo-password:}") String demoPassword,
                          @Value("${app.show-demo-password:false}") boolean showDemoPassword,
                          @Value("${RELIEFMATCH_CI_RESET:false}") boolean isolatedCi) {
        this.authService = authService;
        this.notifications = notifications;
        this.settings = settings;
        this.demoPassword = demoPassword;
        this.demoMode = isolatedCi && showDemoPassword && demoPassword != null && !demoPassword.isBlank();
    }

    /**
     * What the sign-in page needs before anyone is signed in: which sign-in options are on and, in demo mode
     * only, the shared demo accounts and their password.
     */
    @GetMapping("/demo-info")
    public Map<String, Object> demoInfo() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("showPassword", demoMode);
        out.put("password", demoMode ? demoPassword : "");
        out.put("phoneSignIn", settings.flag("phoneSignIn"));
        out.put("volunteerSignup", settings.flag("volunteerSignup"));
        out.put("users", demoMode ? List.of("donor1", "corporate1", "volunteer1", "coordinator1", "transport1",
                "admin") : List.of());
        out.put("partners", authService.partnerNames());
        return out;
    }

    @PostMapping("/login")
    public LoginResult login(@RequestBody LoginRequest req) {
        return authService.login(req.username(), req.password(), req.expectedRole());
    }

    /** Donor sign-in with a mobile number: creates the account the first time. */
    @PostMapping("/donor")
    public LoginResult donor(@RequestBody DonorRequest req) {
        return authService.donorSignIn(req.phone(), req.name(), req.password() != null ? req.password() : req.birthYear(), req.mode());
    }

    /** A volunteer asks for an account. It works only after an administrator approves it. */
    @PostMapping("/register")
    public Map<String, Object> register(@RequestBody RegisterRequest req) {
        return authService.register(req);
    }

    @GetMapping("/me")
    public CurrentUser me(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        return user;
    }

    @PutMapping("/profile")
    public CurrentUser profile(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                               @RequestBody ProfileRequest req) {
        return authService.updateProfile(user, req);
    }

    /** The app sends the person's live position here when the device allows it. */
    @PutMapping("/location")
    public CurrentUser location(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                @RequestBody LocationRequest req) {
        return authService.saveLocation(user, req);
    }

    @PostMapping("/password")
    public Map<String, Object> password(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,
                                        @RequestHeader("Authorization") String header,
                                        @RequestBody PasswordRequest req) {
        authService.changePassword(user, header.replace("Bearer ", "").trim(), req.current(), req.next());
        return Map.of("changed", true);
    }

    /** The notification bar: latest messages and how many are unread. */
    @GetMapping("/inbox")
    public Map<String, Object> inbox(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        return notifications.inbox(user);
    }

    @PostMapping("/inbox/read")
    public Map<String, Object> read(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user) {
        notifications.markRead(user);
        return Map.of("read", true);
    }

    @PostMapping("/logout")
    public void logout(@RequestHeader("Authorization") String header) {
        authService.logout(header.replace("Bearer ", "").trim());
    }
}
