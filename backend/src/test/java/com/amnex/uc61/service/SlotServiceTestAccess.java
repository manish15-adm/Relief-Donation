package com.amnex.uc61.service;

import java.time.LocalDateTime;

/** Lets tests reach the package-private slot rules. */
public final class SlotServiceTestAccess {
    private SlotServiceTestAccess() {
    }

    public static LocalDateTime first(LocalDateTime now) {
        return SlotService.firstCandidate(now);
    }

    public static LocalDateTime next(LocalDateTime slot) {
        return SlotService.nextCandidate(slot);
    }
}
