package com.amnex.uc61;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.amnex.uc61.security.AuthService;
import com.amnex.uc61.security.Digests;
import com.amnex.uc61.security.PasswordHasher;
import com.amnex.uc61.service.AuditService;
import com.amnex.uc61.service.OfferService;
import com.amnex.uc61.service.PhotoCheck;
import com.amnex.uc61.service.SlotServiceTestAccess;
import com.amnex.uc61.service.TransportService;
import com.amnex.uc61.service.ZoneService;
import com.amnex.uc61.web.Dto.ZoneRequest;
import com.amnex.uc61.web.ApiException;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class UnitTests {

    @Test
    void passwordHashIsCheckedCorrectly() {
        String sample = java.util.UUID.randomUUID().toString();
        String stored = PasswordHasher.hash(sample);
        assertTrue(PasswordHasher.matches(sample, stored));
        assertFalse(PasswordHasher.matches(sample + "x", stored));
        assertFalse(stored.contains(sample));
    }

    @Test
    void yearOfBirthIsHashedTooAndAStoredValueInTheWrongFormNeverMatches() {
        String stored = PasswordHasher.hashLight("1988");
        assertTrue(PasswordHasher.matches("1988", stored));
        assertFalse(PasswordHasher.matches("1989", stored));
        assertFalse(stored.contains("1988$"));
        assertFalse(PasswordHasher.matches("1988", "plain-text"));
        assertFalse(PasswordHasher.matches("1988", "pbkdf2$abc$x$y"));
        assertFalse(PasswordHasher.matches("1988", "pbkdf2$5$AAAA$AAAA"));
        assertFalse(PasswordHasher.matches(null, stored));
    }

    private static Map<String, Object> need(long id, String item, int remaining, String priority, double km) {
        return Map.of("needId", id, "campId", id, "itemCode", item, "remaining", remaining, "priority", priority,
                "distanceKm", km);
    }

    private static Map<String, Object> line(int index, String item, int quantity) {
        return Map.of("index", index, "itemCode", item, "quantity", quantity);
    }

    @Test
    void simplePlanFillsTheMostUrgentNeedFirstThenTheNearestAndNeverMoreThanAsked() {
        List<Map<String, Object>> needs = List.of(need(1, "BLANKETS", 100, "MEDIUM", 5.0),
                need(2, "BLANKETS", 150, "HIGH", 40.0), need(3, "BLANKETS", 500, "MEDIUM", 90.0),
                need(4, "SOAP", 10, "HIGH", 1.0));
        List<Map<String, Object>> plan = OfferService.simplePlan(
                List.of(line(0, "BLANKETS", 200), line(1, "SOAP", 50), line(2, "RICE", 5)), needs);
        assertEquals(3, plan.size());
        assertEquals(2L, plan.get(0).get("needId"));
        assertEquals(150, plan.get(0).get("quantity"));
        assertEquals(1L, plan.get(1).get("needId"));
        assertEquals(50, plan.get(1).get("quantity"));
        assertEquals(4L, plan.get(2).get("needId"));
        assertEquals(10, plan.get(2).get("quantity"));
    }

    @Test
    void firstSlotIsInsideCampHours() {
        assertEquals(LocalDateTime.of(2026, 12, 19, 10, 0),
                SlotServiceTestAccess.first(LocalDateTime.of(2026, 12, 19, 6, 30)));
        assertEquals(LocalDateTime.of(2026, 12, 19, 13, 0),
                SlotServiceTestAccess.first(LocalDateTime.of(2026, 12, 19, 11, 15)));
        assertEquals(LocalDateTime.of(2026, 12, 20, 10, 0),
                SlotServiceTestAccess.first(LocalDateTime.of(2026, 12, 19, 16, 30)));
        assertEquals(LocalDateTime.of(2026, 12, 20, 10, 0),
                SlotServiceTestAccess.first(LocalDateTime.of(2026, 12, 19, 23, 10)));
    }

    @Test
    void nextSlotRollsOverToNextDay() {
        assertEquals(LocalDateTime.of(2026, 12, 20, 10, 0),
                SlotServiceTestAccess.next(LocalDateTime.of(2026, 12, 19, 17, 0)));
        assertEquals(LocalDateTime.of(2026, 12, 19, 12, 0),
                SlotServiceTestAccess.next(LocalDateTime.of(2026, 12, 19, 11, 0)));
    }

    @Test
    void mobileNumbersAreReadInTheUsualWaysOfWritingThem() {
        assertEquals("9876543210", AuthService.normalisePhone("98765 43210"));
        assertEquals("9876543210", AuthService.normalisePhone("+91 98765-43210"));
        assertEquals("9876543210", AuthService.normalisePhone("09876543210"));
        assertThrows(ApiException.class, () -> AuthService.normalisePhone("12345"));
        assertThrows(ApiException.class, () -> AuthService.normalisePhone("1234567890"));
        assertThrows(ApiException.class, () -> AuthService.normalisePhone(null));
    }

    @Test
    void donorPhoneNumbersAreNotWrittenInFullInTheAuditTrail() {
        assertEquals("donor-xxxxxx3210", AuditService.mask("9876543210"));
        assertEquals("coordinator1", AuditService.mask("coordinator1"));
    }

    @Test
    void tokenFingerprintIsStableAndDoesNotContainTheToken() {
        String token = java.util.UUID.randomUUID().toString();
        assertEquals(64, Digests.sha256Hex(token).length());
        assertEquals(Digests.sha256Hex(token), Digests.sha256Hex(token));
        assertFalse(Digests.sha256Hex(token).contains(token));
    }

    @Test
    void trackingCodeHasFiveDigits() {
        assertEquals("RM-00042", TransportService.trackingCode(42));
    }

    private static String picture(int width, int height, boolean blank, String format) throws Exception {
        BufferedImage img = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                int v = blank ? 20 : (x * 255 / width);
                int blue = blank ? 22 : (y * 255 / height);
                img.setRGB(x, y, (v << 16) | ((blank ? 21 : 255 - v) << 8) | (blue & 0xFF));
            }
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, format, out);
        return Base64.getEncoder().encodeToString(out.toByteArray());
    }

    @Test
    void realPhotoIsAcceptedInEitherFormat() throws Exception {
        PhotoCheck.Photo png = PhotoCheck.read(picture(320, 240, false, "png"), "a photo");
        assertEquals("image/png", png.mime());
        assertEquals(320, png.width());
        assertEquals(64, png.sha256().length());
        PhotoCheck.Photo jpg = PhotoCheck.read("data:image/jpeg;base64," + picture(640, 480, false, "jpg"), "a photo");
        assertEquals("image/jpeg", jpg.mime());
        assertEquals(480, jpg.height());
    }

    @Test
    void photoThatShowsNothingIsSentBack() throws Exception {
        String blank = picture(320, 240, true, "png");
        String tiny = picture(40, 40, false, "png");
        String text = Base64.getEncoder().encodeToString("this is a text file, not a photo".getBytes());
        assertTrue(assertThrows(ApiException.class, () -> PhotoCheck.read(blank, "a photo")).getMessage()
                .contains("blank"));
        assertTrue(assertThrows(ApiException.class, () -> PhotoCheck.read(tiny, "a photo")).getMessage()
                .contains("too small"));
        assertTrue(assertThrows(ApiException.class, () -> PhotoCheck.read(text, "a photo")).getMessage()
                .contains("not a photo"));
        assertThrows(ApiException.class, () -> PhotoCheck.read("", "a photo"));
    }

    @Test
    void aDangerZoneIsCheckedBeforeItIsSavedAndLevelsAreRankedFromWatchToSevere() {
        ZoneService.Clean ok = ZoneService.check(new ZoneRequest("  Tapi flood belt ", "flood", "severe", 21.2, 72.83, 16.04, "Keep away"));
        assertEquals("Tapi flood belt", ok.name());
        assertEquals("FLOOD", ok.hazard());
        assertEquals("SEVERE", ok.level());
        assertEquals(16.0, ok.radiusKm());
        assertTrue(ZoneService.rank("SEVERE") > ZoneService.rank("WARNING"));
        assertTrue(ZoneService.rank("WARNING") > ZoneService.rank("WATCH"));
        assertThrows(ApiException.class, () -> ZoneService.check(new ZoneRequest("ab", "FLOOD", "WATCH", 21.2, 72.8, 5.0, "")));
        assertThrows(ApiException.class, () -> ZoneService.check(new ZoneRequest("River belt", "ALIENS", "WATCH", 21.2, 72.8, 5.0, "")));
        assertThrows(ApiException.class, () -> ZoneService.check(new ZoneRequest("River belt", "FLOOD", "PANIC", 21.2, 72.8, 5.0, "")));
        assertThrows(ApiException.class, () -> ZoneService.check(new ZoneRequest("River belt", "FLOOD", "WATCH", 51.5, 0.1, 5.0, "")));
        assertThrows(ApiException.class, () -> ZoneService.check(new ZoneRequest("River belt", "FLOOD", "WATCH", 21.2, 72.8, 900.0, "")));
        assertThrows(ApiException.class, () -> ZoneService.check(new ZoneRequest("River belt", "FLOOD", "WATCH", null, null, 5.0, "")));
    }

    @Test
    void pickupDayAndTimeAreChecked() {
        java.time.LocalDateTime now = java.time.LocalDateTime.of(2026, 12, 18, 13, 30);
        assertNull(OfferService.pickupDay(null, null, now));
        assertNull(OfferService.pickupDay("", " ", now));
        assertEquals(java.time.LocalDate.of(2026, 12, 18), OfferService.pickupDay("2026-12-18", "15:00-18:00", now));
        // 12:00-15:00 is still running at 13:30, so it is allowed; 09:00-12:00 has ended
        assertEquals(java.time.LocalDate.of(2026, 12, 18), OfferService.pickupDay("2026-12-18", "12:00-15:00", now));
        assertThrows(ApiException.class, () -> OfferService.pickupDay("2026-12-18", "09:00-12:00", now));
        assertEquals(java.time.LocalDate.of(2026, 12, 19), OfferService.pickupDay("2026-12-19", "09:00-12:00", now));
        assertThrows(ApiException.class, () -> OfferService.pickupDay("2026-12-17", "15:00-18:00", now));
        assertThrows(ApiException.class, () -> OfferService.pickupDay("2027-01-05", "15:00-18:00", now));
        assertThrows(ApiException.class, () -> OfferService.pickupDay("2026-12-19", "03:00-04:00", now));
        assertThrows(ApiException.class, () -> OfferService.pickupDay("tomorrow", "15:00-18:00", now));
        assertThrows(ApiException.class, () -> OfferService.pickupDay("2026-12-19", "", now));
    }
}
