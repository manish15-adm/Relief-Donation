package com.amnex.uc61.service;

import java.util.List;
import java.util.Map;
import java.time.LocalDate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Audit trail: who did what and when. Donor phone numbers are never written in full. */
@Service
public class AuditService {
    private final JdbcClient jdbc;

    public AuditService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void log(String username, String action, String detail) {
        jdbc.sql("INSERT INTO audit_log (username, action, detail) VALUES (?, ?, ?)")
                .param(mask(username)).param(action).param(detail==null?null:detail.replaceAll("(?<![0-9])[0-9]{10}(?![0-9])","xxxxxx****")).update();
    }

    /** A donor who signs in by phone has the phone number as username: keep only the last four digits. */
    public static String mask(String username) {
        if (username != null && username.matches("[0-9]{10}")) {
            return "donor-xxxxxx" + username.substring(6);
        }
        return username;
    }

    public List<Map<String,Object>> latest(Long before,String search,LocalDate from,LocalDate to) {
        return jdbc.sql("SELECT id,username,action,detail,to_char(at,'YYYY-MM-DD HH24:MI:SS') AS at FROM audit_log"
                +" WHERE id<:before AND (lower(coalesce(username,'')||' '||action||' '||coalesce(detail,'')) LIKE :q)"
                +" AND at>=CAST(:from AS date) AND at<CAST(:to AS date)+interval '1 day' ORDER BY id DESC LIMIT 200")
                .param("before",before==null?Long.MAX_VALUE:before).param("q",searchQuery(search))
                .param("from",from==null?LocalDate.of(1970,1,1):from).param("to",to==null?LocalDate.of(9999,12,30):to).query().listOfRows();
    }

    private static String searchQuery(String search){
        return "%"+(search==null?"":search.strip().toLowerCase(java.util.Locale.ROOT).substring(0,Math.min(search.strip().length(),120)))+"%";
    }

    /** Receipt snapshot preserves the giver, receiving account, goods, timestamps and evidence digest at handover.
     * For historical receipts the donor/partner names are migrated from current stored records, never invented.
     */
    private static final String CAPTURE = """
        INSERT INTO donation_receipt_register(allocation_id,received_at,source,snapshot)
        SELECT a.id,a.delivered_at,:source,jsonb_build_object(
           'allocationId',a.id,'offerId',o.id,'reference','RM-'||lpad(a.id::text,5,'0'),
           'donorId',d.id,'donorName',d.display_name,'donorPhone',d.phone,'donorOrganisation',d.organisation,
           'campId',c.id,'campName',c.name,'campDistrict',c.district,'campAddress',c.address,
           'receiverName',CASE WHEN tr.proof_at IS NOT NULL THEN receiver.display_name ELSE recorder.display_name END,
           'receiverRole',CASE WHEN tr.proof_at IS NOT NULL THEN receiver.role ELSE recorder.role END,
           'recordedBy',coalesce(recorder.display_name,(SELECT al.username FROM audit_log al
               WHERE al.action='DELIVERY_RECEIVED' AND al.detail='allocation '||a.id ORDER BY al.id DESC LIMIT 1)),
           'transportPartner',p.name,'handoverBy',proof_user.display_name,
           'itemName',i.name,'unit',i.unit,'quantity',a.quantity,'deliveryMode',o.delivery_mode,
           'offeredAt',to_char(o.created_at,'YYYY-MM-DD HH24:MI:SS'),
           'receivedAt',to_char(a.delivered_at,'YYYY-MM-DD HH24:MI:SS'),
           'verification',CASE WHEN tr.proof_at IS NOT NULL THEN 'PIN and photo' ELSE 'Staff marked received' END,
           'proofAt',to_char(tr.proof_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS'),
           'proofHash',(SELECT f.sha256 FROM stored_file f WHERE f.kind='DELIVERY_PROOF' AND f.ref_id=a.id ORDER BY f.id DESC LIMIT 1))
        FROM allocation a JOIN offer_line l ON l.id=a.offer_line_id JOIN offer o ON o.id=l.offer_id
        JOIN app_user d ON d.id=o.donor_id JOIN item i ON i.code=l.item_code
        JOIN need n ON n.id=a.need_id JOIN camp c ON c.id=n.camp_id
        LEFT JOIN transport_partner p ON p.id=a.partner_id LEFT JOIN relief_tracking tr ON tr.allocation_id=a.id
        LEFT JOIN app_user receiver ON receiver.id=tr.receiver_id LEFT JOIN app_user recorder ON recorder.id=a.receipt_recorded_by
        LEFT JOIN app_user proof_user ON proof_user.id=tr.proof_by
        WHERE a.status='DELIVERED' AND (:id=0 OR a.id=:id)
          AND NOT EXISTS(SELECT 1 FROM donation_receipt_register r WHERE r.allocation_id=a.id)
        ON CONFLICT (allocation_id) DO NOTHING
        """;
    @Transactional
    public void receipt(long id){jdbc.sql(CAPTURE).param("source","LIVE").param("id",id).update();}
    @Transactional
    public void backfillReceipts(){jdbc.sql(CAPTURE).param("source","LEGACY_BACKFILL").param("id",0L).update();}

    public List<Map<String,Object>> receipts(Long before,String search,LocalDate from,LocalDate to){
        return jdbc.sql("""
            SELECT allocation_id AS id,source,to_char(snapshot_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "snapshotAt",
              snapshot::text AS snapshot FROM donation_receipt_register
            WHERE allocation_id<:before AND lower(snapshot::text) LIKE :q
              AND (:anyFrom OR received_at>=CAST(:from AS date))
              AND (:anyTo OR received_at<CAST(:to AS date)+interval '1 day')
            ORDER BY allocation_id DESC LIMIT 200
            """).param("before",before==null?Long.MAX_VALUE:before).param("q",searchQuery(search))
            .param("anyFrom",from==null).param("anyTo",to==null)
            .param("from",from==null?LocalDate.of(1970,1,1):from).param("to",to==null?LocalDate.of(9999,12,30):to).query().listOfRows();
    }
}
