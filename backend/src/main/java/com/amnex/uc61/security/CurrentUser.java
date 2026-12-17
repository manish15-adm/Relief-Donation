package com.amnex.uc61.security;

/** The signed-in user, attached to each request by AuthInterceptor. */
public record CurrentUser(Long id, String username, String role, String displayName, String organisation,
                          Boolean isCorporate, String phone, String areaName, String address, Double lat, Double lon,
                          Boolean profileComplete, String createdVia, Long partnerId) {

    public static final String REQUEST_ATTRIBUTE = "uc61.currentUser";

    public boolean hasAnyRole(String... roles) {
        for (String r : roles) {
            if (r.equals(role)) {
                return true;
            }
        }
        return false;
    }
}
