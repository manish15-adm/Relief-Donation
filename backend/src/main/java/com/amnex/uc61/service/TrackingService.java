package com.amnex.uc61.service;

import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.security.Digests;
import com.amnex.uc61.web.ApiException;
import java.awt.image.BufferedImage;
import java.awt.Graphics2D;
import java.awt.Color;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Additive chain-of-custody layer. QR is an identifier, never an authorization credential. */
@Service
public class TrackingService {
    private final JdbcClient jdbc;
    private final TransportService transport;
    private final OfferService offers;
    private final FileService files;
    private final AuditService audit;
    private final SecureRandom random = new SecureRandom();
    private static final String PROOF = "DELIVERY_PROOF";
    private static final String BASE = "SELECT a.id, a.status, a.pickup_status, a.partner_id, a.quantity, a.distance_km, a.match_context,"
            + " o.donor_id, o.delivery_mode, n.posted_by, n.priority, n.quantity AS need_quantity, n.allocated, n.stock_on_hand,"
            + " c.added_by, c.name AS camp_name, i.name AS item_name, i.unit, p.name AS partner_name"
            + " FROM allocation a JOIN offer_line l ON l.id=a.offer_line_id JOIN offer o ON o.id=l.offer_id"
            + " JOIN need n ON n.id=a.need_id JOIN camp c ON c.id=n.camp_id JOIN item i ON i.code=l.item_code"
            + " LEFT JOIN transport_partner p ON p.id=a.partner_id WHERE a.id=?";

    public TrackingService(JdbcClient jdbc, TransportService transport, OfferService offers, FileService files, AuditService audit) {
        this.jdbc = jdbc; this.transport = transport; this.offers = offers; this.files = files; this.audit=audit;
    }
    private static ApiException bad(String s) { return new ApiException(HttpStatus.BAD_REQUEST, s); }
    private static ApiException forbidden() { return new ApiException(HttpStatus.FORBIDDEN, "This tracking record is not assigned to your account"); }
    private static boolean same(Object value, Long id) { return value instanceof Number n && id != null && n.longValue() == id.longValue(); }
    private static boolean lead(CurrentUser u) { return u.hasAnyRole("COORDINATOR", "ADMIN"); }
    private static boolean owner(CurrentUser u, Map<String,Object> a) { return same(a.get("donor_id"),u.id()); }
    private static boolean carrier(CurrentUser u, Map<String,Object> a) { return u.hasAnyRole("TRANSPORT") && same(a.get("partner_id"),u.partnerId()); }
    private static boolean receiver(CurrentUser u, Map<String,Object> a) {
        return lead(u) || (u.hasAnyRole("VOLUNTEER") && (same(a.get("posted_by"),u.id()) || same(a.get("added_by"),u.id())));
    }
    private static boolean scheduled(Map<String,Object> a) { return "SCHEDULED".equals(a.get("status")); }
    private static boolean picked(Map<String,Object> a) { return "PICKED_UP".equals(a.get("pickup_status")); }
    private static boolean self(Map<String,Object> a) { return "SELF".equals(a.get("delivery_mode")); }
    private Map<String,Object> allocation(CurrentUser u, long id, boolean lock) {
        List<Map<String,Object>> rows = jdbc.sql(BASE+(lock?" FOR UPDATE OF a":"")).param(id).query().listOfRows();
        if (rows.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND,"Tracking record not found");
        Map<String,Object> a=rows.get(0);
        if (!owner(u,a) && !carrier(u,a) && !receiver(u,a)) throw forbidden();
        return a;
    }
    private Map<String,Object> entry(long id, boolean lock) {
        jdbc.sql("INSERT INTO relief_tracking(allocation_id,public_code) VALUES (?,?) ON CONFLICT(allocation_id) DO NOTHING")
                .param(id).param("RM1:"+UUID.randomUUID()).update();
        return jdbc.sql("SELECT *, pin_expires_at > now() AS pin_active, pin_issued_at > now()-interval '30 seconds' AS cooling,"
                + " last_location_at > now()-interval '5 minutes' AS location_fresh FROM relief_tracking WHERE allocation_id=?"+(lock?" FOR UPDATE":""))
                .param(id).query().singleRow();
    }
    private void event(long id, CurrentUser u, String what) {
        jdbc.sql("INSERT INTO relief_tracking_event(allocation_id,event,actor_id) VALUES (?,?,?)").param(id).param(what).param(u.id()).update();
        audit.log(u.username(),what,"allocation "+id);
    }
    private static String timestamp(Object t) { return t == null ? null : t instanceof java.sql.Timestamp ts ? ts.toInstant().toString() : t.toString(); }
    private static void verifyCode(Map<String,Object> t,String code) {
        if (code==null || !MessageDigest.isEqual(String.valueOf(t.get("public_code")).getBytes(StandardCharsets.UTF_8),code.trim().getBytes(StandardCharsets.UTF_8)))
            throw bad("The scanned or entered QR code does not match this allocation");
    }
    private static boolean scannedByPartner(Map<String,Object> a, Map<String,Object> t) {
        return t.get("pickup_scan_at") != null && a.get("partner_id") != null && a.get("partner_id").equals(t.get("pickup_scan_partner"));
    }
    @Transactional
    public Map<String,Object> view(CurrentUser u,long id) {
        Map<String,Object> a=allocation(u,id,true);
        Map<String,Object> t=entry(id,false);
        Map<String,Object> r=new LinkedHashMap<>();
        r.put("id",id); r.put("status",a.get("status")); r.put("pickupStatus",a.get("pickup_status")); r.put("camp",a.get("camp_name"));
        r.put("item",a.get("item_name")); r.put("unit",a.get("unit")); r.put("quantity",a.get("quantity")); r.put("partner",a.get("partner_name"));
        r.put("priority",a.get("priority")); r.put("distanceKm",a.get("distance_km")); r.put("matchContext",a.get("match_context"));
        r.put("remaining",Math.max(0,((Number)a.get("need_quantity")).intValue()-((Number)a.get("allocated")).intValue()));
        r.put("stockOnHand",a.get("stock_on_hand"));
        r.put("qrCode",owner(u,a)||carrier(u,a)&&scannedByPartner(a,t)?t.get("public_code"):null);
        r.put("canScanPickup",scheduled(a)&&carrier(u,a)&&("ACCEPTED".equals(a.get("pickup_status"))||picked(a))&&!scannedByPartner(a,t));
        r.put("canIssuePin",scheduled(a)&&receiver(u,a)&&(self(a)||picked(a)));
        r.put("canSubmitProof",scheduled(a)&&(self(a)&&owner(u,a)||!self(a)&&carrier(u,a)&&picked(a)&&scannedByPartner(a,t)));
        r.put("canShareLocation",scheduled(a)&&carrier(u,a)&&("ACCEPTED".equals(a.get("pickup_status"))||picked(a)));
        r.put("pinActive",Boolean.TRUE.equals(t.get("pin_active"))&&((Number)t.get("pin_attempts")).intValue()<5);
        r.put("proofAt",timestamp(t.get("proof_at"))); r.put("pickupScanAt",timestamp(t.get("pickup_scan_at")));
        r.put("canViewProof",t.get("proof_at")!=null&&receiver(u,a));
        boolean fresh=scheduled(a)&&Boolean.TRUE.equals(t.get("location_fresh"))&&a.get("partner_id")!=null&&a.get("partner_id").equals(t.get("location_partner"));
        r.put("locationShared",fresh);
        if (fresh&&(lead(u)||carrier(u,a))) { r.put("lat",t.get("last_lat")); r.put("lon",t.get("last_lon")); r.put("accuracy",t.get("last_accuracy")); r.put("locationAt",timestamp(t.get("last_location_at"))); }
        r.put("events",jdbc.sql("SELECT event, at::text AS at FROM relief_tracking_event WHERE allocation_id=? ORDER BY id DESC LIMIT 30").param(id).query().listOfRows());
        return r;
    }
    @Transactional
    public Map<String,Object> pickup(CurrentUser u,long id,String code) {
        Map<String,Object> a=allocation(u,id,true);
        if (!carrier(u,a)||!scheduled(a)||!("ACCEPTED".equals(a.get("pickup_status"))||picked(a))) throw forbidden();
        Map<String,Object> t=entry(id,true); verifyCode(t,code);
        if (!scannedByPartner(a,t)) {
            if (!picked(a)) transport.act(u,id,"picked-up");
            jdbc.sql("UPDATE relief_tracking SET pickup_scan_at=now(),pickup_scan_partner=? WHERE allocation_id=?").param(u.partnerId()).param(id).update();
            event(id,u,"PICKUP_QR_CONFIRMED");
        }
        return Map.of("saved",true);
    }
    @Transactional
    public Map<String,Object> issuePin(CurrentUser u,long id,String code,boolean acknowledged) {
        Map<String,Object> a=allocation(u,id,true);
        if (!receiver(u,a)||owner(u,a)||!scheduled(a)||( !self(a)&&!picked(a))) throw forbidden();
        if(!acknowledged) throw bad("Confirm the items are physically present before issuing a handover PIN");
        Map<String,Object> t=entry(id,true); verifyCode(t,code);
        if (!self(a)&&!scannedByPartner(a,t)) throw bad("The assigned partner must confirm pickup by QR before issuing the handover PIN");
        if (Boolean.TRUE.equals(t.get("cooling"))) throw bad("Please wait 30 seconds before issuing a new PIN");
        String pin=String.format("%06d",random.nextInt(1_000_000)); String salt=UUID.randomUUID().toString();
        jdbc.sql("UPDATE relief_tracking SET pin_hash=?,pin_salt=?,pin_issued_at=now(),pin_expires_at=now()+interval '10 minutes',pin_attempts=0, receiver_id=? WHERE allocation_id=?")
                .param(Digests.sha256Hex(salt+":"+pin)).param(salt).param(u.id()).param(id).update();
        event(id,u,"HANDOVER_PIN_ISSUED");
        return Map.of("pin",pin,"expiresInSeconds",600);
    }
    /** Invalid PIN attempts commit, but a successful photo/receipt transition is one transaction. */
    @Transactional
    public Map<String,Object> prove(CurrentUser u,long id,String pin,String photo,boolean acknowledged) {
        Map<String,Object> a=allocation(u,id,true); Map<String,Object> t=entry(id,true);
        if (!scheduled(a)||!(self(a)&&owner(u,a)||!self(a)&&carrier(u,a)&&picked(a)&&scannedByPartner(a,t))) throw forbidden();
        if (!acknowledged) throw bad("Confirm that goods were handed over to the camp");
        if (!Boolean.TRUE.equals(t.get("pin_active"))||t.get("pin_hash")==null||((Number)t.get("pin_attempts")).intValue()>=5) throw bad("PIN expired, unavailable or locked. Ask the camp for a new PIN.");
        String candidate=pin==null?"":pin.trim();
        String hash=Digests.sha256Hex(t.get("pin_salt")+":"+candidate);
        if (!candidate.matches("[0-9]{6}")||!MessageDigest.isEqual(hash.getBytes(StandardCharsets.UTF_8),String.valueOf(t.get("pin_hash")).getBytes(StandardCharsets.UTF_8))) {
            jdbc.sql("UPDATE relief_tracking SET pin_attempts=pin_attempts+1 WHERE allocation_id=?").param(id).update();
            return Map.of("saved",false,"message","Incorrect PIN. Ask the camp to verify it; five incorrect attempts lock this PIN.");
        }
        PhotoCheck.Photo checked=PhotoCheck.read(photo,"a delivery photo");
        if (!checked.mime().equals("image/jpeg")&&!checked.mime().equals("image/png")) throw bad("Please use a JPEG or PNG delivery photo");
        // Re-encode to discard embedded metadata (including EXIF), and limit stored dimensions.
        try {
            BufferedImage original=ImageIO.read(new ByteArrayInputStream(checked.bytes()));
            if(original==null) throw bad("Unable to read the delivery photo");
            double scale=Math.min(1.0,1280.0/Math.max(original.getWidth(),original.getHeight()));
            BufferedImage clean=new BufferedImage(Math.max(1,(int)(original.getWidth()*scale)),Math.max(1,(int)(original.getHeight()*scale)),BufferedImage.TYPE_INT_RGB);
            Graphics2D g=clean.createGraphics(); g.setColor(Color.WHITE);g.fillRect(0,0,clean.getWidth(),clean.getHeight());g.drawImage(original,0,0,clean.getWidth(),clean.getHeight(),null);g.dispose();
            ByteArrayOutputStream bytes=new ByteArrayOutputStream(); ImageIO.write(clean,"jpg",bytes); byte[] data=bytes.toByteArray();
            files.save(PROOF,id,new PhotoCheck.Photo(data,"image/jpeg",Digests.sha256Hex(data),clean.getWidth(),clean.getHeight()),u.id());
        } catch (java.io.IOException e) { throw bad("Delivery photo could not be processed"); }
        offers.markDelivered(u,id,true);
        jdbc.sql("UPDATE relief_tracking SET proof_at=now(),proof_by=?,proof_ack='Camp PIN and handover acknowledged',pin_hash=NULL,pin_salt=NULL,pin_expires_at=NULL,last_lat=NULL,last_lon=NULL,last_accuracy=NULL,last_location_at=NULL,location_partner=NULL,location_session=NULL WHERE allocation_id=?").param(u.id()).param(id).update();
        event(id,u,"DELIVERY_PROOF_VERIFIED");
        audit.receipt(id);
        return Map.of("saved",true);
    }
    @Transactional
    public Map<String,Object> photo(CurrentUser u,long id) {
        Map<String,Object> a=allocation(u,id,false);
        if(!receiver(u,a)) throw forbidden();
        return files.load(PROOF,id);
    }
    @Transactional
    public Map<String,Object> startLocation(CurrentUser u,long id) {
        Map<String,Object> a=allocation(u,id,true);
        if (!carrier(u,a)||!scheduled(a)||!("ACCEPTED".equals(a.get("pickup_status"))||picked(a))) throw forbidden();
        entry(id,true); String session=UUID.randomUUID().toString();
        jdbc.sql("UPDATE relief_tracking SET location_session=?, location_partner=?,last_lat=NULL,last_lon=NULL,last_accuracy=NULL,last_location_at=NULL WHERE allocation_id=?").param(session).param(u.partnerId()).param(id).update();
        audit.log(u.username(),"LOCATION_SHARING_STARTED","allocation "+id);
        return Map.of("session",session);
    }
    @Transactional
    public Map<String,Object> location(CurrentUser u,long id,String session,Double lat,Double lon,Double accuracy) {
        Map<String,Object> a=allocation(u,id,true);
        if (!carrier(u,a)||!scheduled(a)||!("ACCEPTED".equals(a.get("pickup_status"))||picked(a))) throw forbidden();
        if(lat==null||lon==null||accuracy==null||!Double.isFinite(lat)||!Double.isFinite(lon)||!Double.isFinite(accuracy)||Math.abs(lat)>90||Math.abs(lon)>180||accuracy<0||accuracy>50000) throw bad("Invalid location reading");
        Map<String,Object> t=entry(id,true);
        if(session==null||!session.equals(t.get("location_session"))||!same(t.get("location_partner"),u.partnerId())) throw bad("Location sharing is not active; start sharing again");
        jdbc.sql("UPDATE relief_tracking SET last_lat=?,last_lon=?,last_accuracy=?,last_location_at=now(),location_partner=? WHERE allocation_id=? AND (last_location_at IS NULL OR last_location_at < now()-interval '5 seconds' OR location_partner IS DISTINCT FROM ?)")
                .param(lat).param(lon).param(accuracy).param(u.partnerId()).param(id).param(u.partnerId()).update();
        return Map.of("saved",true);
    }
    @Transactional
    public Map<String,Object> stop(CurrentUser u,long id,String session) {
        Map<String,Object> a=allocation(u,id,true); if(!carrier(u,a)) throw forbidden();
        jdbc.sql("UPDATE relief_tracking SET last_lat=NULL,last_lon=NULL,last_accuracy=NULL,last_location_at=NULL,location_partner=NULL,location_session=NULL WHERE allocation_id=? AND location_partner=? AND location_session=?")
                .param(id).param(u.partnerId()).param(session).update(); audit.log(u.username(),"LOCATION_SHARING_STOPPED","allocation "+id); return Map.of("saved",true);
    }
    public Map<String,Object> operations(CurrentUser u) {
        if (!lead(u)) throw forbidden();
        Map<String,Object> r=new LinkedHashMap<>();
        r.put("counts",jdbc.sql("SELECT count(*) FILTER (WHERE a.status='SCHEDULED') AS scheduled,"
                + " count(*) FILTER (WHERE a.status='SCHEDULED' AND a.pickup_status IS NOT NULL AND a.partner_id IS NULL) AS unassigned,"
                + " count(*) FILTER (WHERE a.status='SCHEDULED' AND a.pickup_status='PICKED_UP') AS \"inTransit\","
                + " count(*) FILTER (WHERE a.status='DELIVERED' AND t.proof_at IS NOT NULL) AS \"verifiedReceipts\","
                + " (SELECT count(*) FROM need WHERE status='VERIFIED' AND allocated<quantity) AS \"openNeeds\""
                + " FROM allocation a LEFT JOIN relief_tracking t ON t.allocation_id=a.id").query().singleRow());
        r.put("partners",jdbc.sql("SELECT p.id,p.name,p.districts,p.active,p.max_open_jobs AS \"capacity\","
                + " (SELECT count(*) FROM allocation a WHERE a.partner_id=p.id AND a.status='SCHEDULED') AS \"openJobs\" FROM transport_partner p ORDER BY p.name").query().listOfRows());
        r.put("locations",jdbc.sql("SELECT a.id, p.name AS partner,c.name AS camp, t.last_lat AS lat,t.last_lon AS lon,t.last_accuracy AS accuracy,t.last_location_at::text AS at"
                + " FROM relief_tracking t JOIN allocation a ON a.id=t.allocation_id JOIN transport_partner p ON p.id=a.partner_id"
                + " JOIN need n ON n.id=a.need_id JOIN camp c ON c.id=n.camp_id WHERE a.status='SCHEDULED' AND a.partner_id=t.location_partner"
                + " AND t.last_location_at > now()-interval '5 minutes' AND t.last_lat IS NOT NULL AND a.pickup_status IN ('ACCEPTED','PICKED_UP') ORDER BY t.last_location_at DESC LIMIT 300").query().listOfRows());
        return r;
    }
    @Transactional
    public Map<String,Object> capacity(CurrentUser u,long id,Integer value) {
        if(!u.hasAnyRole("ADMIN")) throw forbidden(); if(value==null||value<1||value>500) throw bad("Capacity must be 1–500 simultaneous jobs");
        int updated=jdbc.sql("UPDATE transport_partner SET max_open_jobs=? WHERE id=?").param(value).param(id).update();
        if(updated!=1) throw bad("Transport partner not found"); audit.log(u.username(),"TRANSPORT_CAPACITY_CHANGED","partner "+id+": "+value); return Map.of("saved",true);
    }
}
