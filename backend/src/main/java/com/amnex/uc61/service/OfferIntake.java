package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.web.ApiException;
import com.amnex.uc61.web.Dto.OfferRequest;
import com.amnex.uc61.web.Dto.OfferView;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * First step of every offer (FR-002): understand what the donor is offering.
 * A donor can also pick the items from the list, or check what was read and confirm it before it is saved.
 * Text and voice offers are classified from the words. A photo is first checked as a file, then read by the
 * approved AI model, which also says whether the photo shows relief items at all. A photo that does not is
 * sent back to the donor with the reason, and nothing is saved.
 *
 * Understanding the offer and planning the match talk to the AI service and can take a few seconds, so they
 * run outside any database transaction. Only the saving itself (OfferService.save) holds locks, and only for
 * a moment. That keeps the system quick when many people offer at the same time.
 */
@Service
public class OfferIntake {
    private static final Logger log = LoggerFactory.getLogger(OfferIntake.class);
    private static final Set<String> CHANNELS = Set.of("TEXT", "VOICE", "PHOTO", "LIST");
    private static final String NOT_RECOGNISED = "Sorry, we could not recognise any relief items."
            + " Try naming the items, for example '20 blankets'.";
    private static final String MONEY = "ReliefMatch matches goods only and cannot take money. If you would like to"
            + " give items instead, the list on this page shows what camps need most right now.";

    private final AiClient ai;
    private final OfferService offers;
    private final SettingsService settings;
    private final AuditService audit;
    private final StandbyService standby;

    public OfferIntake(AiClient ai, OfferService offers, SettingsService settings, AuditService audit,
                       StandbyService standby) {
        this.ai = ai;
        this.offers = offers;
        this.settings = settings;
        this.audit = audit;
        this.standby = standby;
    }

    /** What was understood from an offer before anything is saved. */
    private record Understood(String channel, String text, PhotoCheck.Photo photo, Map<String, Object> result,
                              List<Map<String, Object>> known) {
    }

    /**
     * Reads an offer without saving it, so the donor can check the items and quantities first (used for
     * photos, and for any offer the donor wants to check). The answer lists each item with its quantity,
     * whether camps accept it and how much camps need right now.
     */
    public Map<String, Object> analyse(CurrentUser user, OfferRequest req) {
        Understood u = understand(user, req, false);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("channel", u.channel());
        out.put("language", String.valueOf(u.result().getOrDefault("language", "en")));
        out.put("method", String.valueOf(u.result().getOrDefault("method", "")));
        out.put("photoChecked", Boolean.TRUE.equals(u.result().get("photoChecked")));
        out.put("lines", offers.describe(u.known()));
        return out;
    }

    public OfferView submit(CurrentUser user, OfferRequest req) {
        Understood u = understand(user, req, true);
        String channel = u.channel();
        List<Map<String, Object>> known = u.known();
        String text = u.text().isEmpty() && req.lines() != null && !req.lines().isEmpty()
                ? offers.summary(known) : u.text();
        String language = String.valueOf(u.result().getOrDefault("language", "en"));
        String method = String.valueOf(u.result().getOrDefault("method", ""));

        OfferService.Plan plan = offers.planExact(user, req, known);
        Long offerId = offers.save(user, req, channel, text, language, method, known, u.photo(), plan);
        // The offer is saved. What follows adds to it, and a problem there must not lose the offer.
        boolean anyProposal = false;
        try {
            anyProposal = offers.saveNear(offerId, offers.planNear(offerId));
        } catch (RuntimeException e) {
            log.warn("Near matches could not be prepared for offer {}: {}", offerId, e.getMessage());
        }
        try {
            offers.finish(user, offerId, channel, anyProposal);
        } catch (RuntimeException e) {
            log.error("Messages for offer {} could not be prepared", offerId, e);
        }
        try {
            // What no camp needs right now stays on the standby list; the donor is asked when a camp needs it.
            standby.keep(offerId);
        } catch (RuntimeException e) {
            log.error("Standby stock for offer {} could not be saved", offerId, e);
        }
        return offers.get(offerId);
    }

    /**
     * Checks the request and works out which items are offered. When the donor already confirmed the items
     * on the screen (lines), they are taken as given and the text is not read again; a photo is still checked
     * as a file.
     */
    private Understood understand(CurrentUser user, OfferRequest req, boolean saving) {
        if (req == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Offer details are required");
        }
        String channel = req.channel() == null ? "TEXT" : req.channel().toUpperCase();
        if (!CHANNELS.contains(channel)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Channel must be TEXT, VOICE, PHOTO or LIST");
        }
        if (saving && (req.lat() == null || req.lon() == null)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please choose your location");
        }
        if (saving && (req.lat() < 6 || req.lat() > 38 || req.lon() < 68 || req.lon() > 98)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "The location must be inside India");
        }
        String text = req.text() == null ? "" : req.text().trim();
        if (text.length() > 2000) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please keep the description under 2000 characters");
        }
        if (saving) {
            offers.checkDeliveryChoice(user, req);
        }
        boolean confirmed = req.lines() != null && !req.lines().isEmpty();
        if (channel.equals("LIST") && !confirmed) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Please pick at least one item");
        }
        Map<String, Object> llm = settings.llmForCalls();

        PhotoCheck.Photo photo = null;
        Map<String, Object> result;
        if (confirmed) {
            if (channel.equals("PHOTO")) {
                photo = PhotoCheck.read(req.imageBase64(), "a photo of the items");
            }
            result = offers.confirmedLines(req.lines(), channel.equals("LIST") ? "list" : "confirmed");
        } else if (channel.equals("PHOTO")) {
            photo = PhotoCheck.read(req.imageBase64(), "a photo of the items");
            result = ai.classifyImage(photo.base64(), photo.mime(), text, llm);
            if (Boolean.FALSE.equals(result.get("relevant"))) {
                String reason = tidy(result.get("reason"));
                audit.log(user.username(), "PHOTO_SENT_BACK", reason);
                throw new ApiException(HttpStatus.BAD_REQUEST, "This photo does not seem to show relief items"
                        + (reason.isEmpty() ? "" : " (" + reason + ")")
                        + ". Please take a clear photo of the items you want to give, or type them instead.");
            }
            if (lines(result).isEmpty()) {
                boolean looked = Boolean.TRUE.equals(result.get("photoChecked"));
                throw new ApiException(HttpStatus.BAD_REQUEST, looked
                        ? "We could not recognise relief items in this photo. Please take a clearer photo or type"
                        + " the items."
                        : "Photos are read automatically only when the AI model is connected. For now, please also"
                        + " type what the photo shows, for example '20 blankets'.");
            }
        } else {
            if (text.isEmpty()) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Please describe what you would like to give");
            }
            try {
                result = ai.classifyText(text, llm);
            } catch (ApiException e) {
                // The AI service is not reachable. A donor who picked a listed need can still give to it.
                result = offers.lineForChosenNeed(req.targetNeedId(), text);
                if (result == null) {
                    throw e;
                }
            }
            if (lines(result).isEmpty()) {
                throw new ApiException(HttpStatus.BAD_REQUEST, Boolean.TRUE.equals(result.get("money"))
                        ? MONEY : NOT_RECOGNISED);
            }
        }
        List<Map<String, Object>> known = offers.knownLines(result);
        if (known.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, NOT_RECOGNISED);
        }
        return new Understood(channel, text, photo, result, known);
    }

    private static List<?> lines(Map<String, Object> result) {
        Object value = result.get("lines");
        return value instanceof List<?> list ? list : List.of();
    }

    private static String tidy(Object value) {
        String text = value == null ? "" : String.valueOf(value).replaceAll("[\\p{Cntrl}<>]", " ").trim();
        return text.length() > 140 ? text.substring(0, 140) : text;
    }
}
