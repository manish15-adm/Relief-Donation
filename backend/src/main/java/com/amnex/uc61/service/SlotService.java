package com.amnex.uc61.service;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Delivery slots (FR-004): one-hour slots at each camp between 10:00 and 18:00,
 * at most 5 deliveries per camp per slot, starting at least one hour from now.
 */
@Service
public class SlotService {
    static final int FIRST_HOUR = 10;
    static final int LAST_START_HOUR = 17;
    static final int CAPACITY_PER_SLOT = 5;

    private final JdbcClient jdbc;

    public SlotService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public LocalDateTime nextFreeSlot(Long campId) {
        LocalDateTime slot = firstCandidate(LocalDateTime.now(ZoneId.of("Asia/Kolkata")));
        for (int i = 0; i < 200; i++) {
            Integer booked = jdbc.sql("SELECT count(*) FROM allocation a JOIN need n ON n.id = a.need_id"
                            + " WHERE n.camp_id = ? AND a.slot_start = ? AND a.status <> 'CANCELLED'")
                    .param(campId).param(Timestamp.valueOf(slot)).query(Integer.class).single();
            if (booked < CAPACITY_PER_SLOT) {
                return slot;
            }
            slot = nextCandidate(slot);
        }
        return slot;
    }

    /** The first slot that starts at least one hour from now, inside camp hours. */
    static LocalDateTime firstCandidate(LocalDateTime now) {
        LocalDateTime slot = now.truncatedTo(ChronoUnit.HOURS).plusHours(2);
        if (slot.getHour() < FIRST_HOUR) {
            return slot.withHour(FIRST_HOUR);
        }
        if (slot.getHour() > LAST_START_HOUR) {
            return slot.plusDays(1).withHour(FIRST_HOUR);
        }
        return slot;
    }

    static LocalDateTime nextCandidate(LocalDateTime slot) {
        LocalDateTime next = slot.plusHours(1);
        if (next.getHour() > LAST_START_HOUR || next.getHour() < FIRST_HOUR) {
            return slot.plusDays(1).withHour(FIRST_HOUR);
        }
        return next;
    }
}
