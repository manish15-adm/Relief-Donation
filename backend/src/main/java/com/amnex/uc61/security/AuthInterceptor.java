package com.amnex.uc61.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/** Every /api call (except login and health) must carry a valid sign-in token. */
@Component
public class AuthInterceptor implements HandlerInterceptor {
    private final AuthService authService;

    public AuthInterceptor(AuthService authService) {
        this.authService = authService;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
            throws Exception {
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
            return true;
        }
        String header = request.getHeader("Authorization");
        CurrentUser user = null;
        if (header != null && header.startsWith("Bearer ")) {
            user = authService.findByToken(header.substring(7).trim());
        }
        if (user == null) {
            response.setStatus(401);
            response.setContentType("application/json");
            response.getWriter().write("{\"status\":401,\"error\":\"Please sign in\"}");
            return false;
        }
        request.setAttribute(CurrentUser.REQUEST_ATTRIBUTE, user);
        return true;
    }
}
