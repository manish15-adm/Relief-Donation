package com.amnex.uc61.web;

import java.util.List;
import java.util.Map;

/** Data shapes sent to and from the screens. */
public final class Dto {
    private Dto() {
    }

    // ---------------------------------------------------------------- accounts

    public record LoginRequest(String username, String password, String expectedRole) {
    }

    /** A donor signs in with a mobile number. The name is only needed the first time. */
    public record DonorRequest(String phone, String name, String birthYear, String password, String mode) {
    }

    /**
     * A volunteer, transport partner or coordinator asks for an account, which an administrator approves.
     * role is VOLUNTEER when left out. A transport partner also says which partner they work for.
     */
    public record RegisterRequest(String displayName, String username, String password, String phone,
                                  String organisation, String areaName, Double lat, Double lon, String role,
                                  Long partnerId) {
    }

    /** The person's live position, sent by the app when the device allows it. */
    public record LocationRequest(Double lat, Double lon, String areaName) {
    }

    public record ProfileRequest(String displayName, String phone, String areaName, String address,
                                 Double lat, Double lon) {
    }

    public record PasswordRequest(String current, String next) {
    }

    public record UserRequest(String username, String displayName, String role, String organisation,
                              String phone, String password, Long partnerId) {
    }

    public record SwitchRequest(Boolean on) {
    }

    public record UserView(Long id, String username, String role, String displayName, String organisation,
                           String phone, String areaName, Boolean active, String approval, String createdVia,
                           String createdAt, String lastLoginAt, Integer offers, String partnerName) {
    }

    // ---------------------------------------------------------------- needs and camps

    public record NeedRequest(Long campId, String itemCode, Integer quantity, String priority, String note,
                              Integer peopleAffected, Integer stockOnHand, String proofBase64) {
    }

    /** What the coordinator records when verifying or rejecting a need. */
    public record VerifyRequest(Boolean approve, String method, String note, Integer quantity, String priority,
                                Boolean contactedCamp, Boolean stockChecked, Boolean quantityConfirmed,
                                Boolean locationConfirmed, String reason, Boolean proofChecked) {
    }

    /** Several items for one camp in one go, with one proof photo. */
    public record NeedBatchRequest(Long campId, String proofBase64, Integer peopleAffected, String note,
                                   List<NeedItem> items) {
    }

    public record NeedItem(String itemCode, Integer quantity, String priority, Integer stockOnHand) {
    }

    public record CampRequest(String name, String district, String address, Double lat, Double lon,
                              Integer people, String contactName, String contactPhone, String state) {
    }

    public record CampView(Long id, String name, String district, String address, Double lat, Double lon,
                           Integer people, String contactName, String contactPhone, String status,
                           String addedByName, String state, String addedAt) {
    }

    /** A coordinator or admin approves or rejects a location added by a volunteer. */
    public record CampDecision(Boolean approve, String reason) {
    }

    /** A danger zone as sent to the screens. campsInside counts verified camps whose location is inside the circle. */
    public record ZoneView(Long id, String name, String hazard, String level, Double lat, Double lon,
                           Double radiusKm, String advice, Boolean active, String since, Integer campsInside,
                           String campNames) {
    }

    public record ZoneRequest(String name, String hazard, String level, Double lat, Double lon, Double radiusKm,
                              String advice) {
    }

    public record OpenNeedView(Long id, Long campId, String campName, String district, String campAddress,
                               Double campLat, Double campLon, String itemCode, String itemName, String unit,
                               Integer remaining, Integer quantity, String priority, Double distanceKm) {
    }

    public record NeedView(Long id, Long campId, String campName, String district, String itemCode, String itemName,
                           String unit, Integer quantity, Integer allocated, Integer delivered, String priority,
                           String status, String note, String postedBy, String createdAt,
                           Integer peopleAffected, Integer stockOnHand, Integer requestedQuantity,
                           String verifiedByName, String verifiedAt, String verifyMethod, String verifyNote,
                           String rejectReason, String campStatus, Integer campPeople, Double campLat,
                           Double campLon, String campAddress, String campContactName, String campContactPhone,
                           Boolean hasProof, Integer waitingMinutes) {
    }

    /** One automatic check shown to the coordinator: level is ok, warn or info. */
    public record CheckView(String level, String text) {
    }

    public record ReviewView(NeedView need, List<CheckView> checks) {
    }

    // ---------------------------------------------------------------- offers and deliveries

    /**
     * lines: the items and quantities the donor confirmed (after a photo was read, or picked from the list).
     * When lines are given the text is not read again. pickupDate is yyyy-MM-dd, pickupWindow like 09:00-12:00.
     */
    public record OfferRequest(String channel, String text, String imageBase64, String mimeType,
                               Double lat, Double lon, String areaName, Boolean corporate, Long targetNeedId,
                               String deliveryMode, String pickupAddress, String pickupPhone,
                               String pickupDate, String pickupWindow, List<OfferItem> lines) {
    }

    public record OfferItem(String itemCode, Integer quantity) {
    }

    /**
     * Standby stock: something a donor offered that no camp needed then. When status is ASKED, a camp needs
     * it now and the camp fields say where.
     */
    public record StandbyView(Long id, Long offerId, String itemCode, String itemName, String unit,
                              Integer quantity, String status, String areaName, String createdAt,
                              String donorName, Long needId, String campName, String campAddress,
                              Integer needRemaining, String priority, Double distanceKm, String askedAt,
                              String deliveryMode) {
    }

    /** yes = "I can still give this". With yes, the donor also says how the items will reach the camp. */
    public record StandbyAnswer(Boolean yes, String deliveryMode, String pickupAddress, String pickupPhone,
                                String pickupDate, String pickupWindow) {
    }

    public record AllocationView(Long id, Long needId, String campName, String campAddress, Double campLat,
                                 Double campLon, Integer quantity, Double distanceKm, String slotStart,
                                 String slotEnd, String status, Integer needQuantity, Integer needDelivered,
                                 Boolean nearMatch, String neededItemName, String decisionNote,
                                 String pickupStatus, String partnerName, String partnerPhone,
                                 String campContactName, String campContactPhone) {
    }

    public record LineView(Long id, String itemCode, String itemName, String unit, Integer quantity,
                           Boolean quantityEstimated, Boolean accepted, Integer matchedQty, String status,
                           List<AllocationView> allocations) {
    }

    public record OfferView(Long id, String donorName, String channel, String language, String method,
                            String rawText, String areaName, Boolean corporate, String redirectMessage,
                            String createdAt, String deliveryMode, String pickupAddress, List<LineView> lines,
                            List<OpenNeedView> suggestions, String pickupWhen, List<StandbyView> standby) {
    }

    public record DeliveryView(Long id, String donorName, String donorPhone, String donorArea, String campName,
                               String itemName, String unit, Integer quantity, String slotStart, String slotEnd,
                               String status, String deliveryMode, String pickupStatus, Long partnerId,
                               String partnerName, Boolean nearMatch, String neededItemName, String pickupWhen) {
    }

    /** A near-match offer waiting for a coordinator's decision. */
    public record ProposalView(Long id, Long offerId, String donorName, String donorArea, String offeredItemName,
                               String unit, Integer quantity, Long needId, String neededItemName, String campName,
                               String district, Integer needRemaining, String priority, Double distanceKm,
                               String createdAt, String guidance, String deliveryMode, String rawText) {
    }

    public record DecisionRequest(Boolean approve, String note) {
    }

    public record PickupView(Long id, String trackingCode, String donorName, String pickupAddress,
                             String pickupPhone, String donorArea, String itemName, String unit, Integer quantity,
                             String campName, String campAddress, Double campLat, Double campLon,
                             String campContactName, String campContactPhone, String slotStart, String slotEnd,
                             String pickupStatus, String status, Long partnerId, String partnerName,
                             String pickupWhen) {
    }

    public record AssignRequest(Long partnerId) {
    }

    // ---------------------------------------------------------------- administration

    public record AiSettingsRequest(String baseUrl, String model, String apiKey) {
    }

    public record SimulationRequest(Integer donors, Integer seed, Double ignoreRatePercent,
                                    Double switchRatePercent, Double noShowRatePercent) {
    }

    public record SettingsRequest(Map<String, Object> features, String googleMapsKey) {
    }
}
