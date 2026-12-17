package com.amnex.uc61.service;

import com.amnex.uc61.web.ApiException;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Keeps uploaded photos (proof for a need, photo of an offer) with a fingerprint of each one.
 * In the hackathon build they are kept in the database. On the shared platform the same three methods
 * would write to the object store (MinIO) instead.
 */
@Service
public class FileService {
    public static final String NEED_PROOF = "NEED_PROOF";
    public static final String OFFER_PHOTO = "OFFER_PHOTO";

    private final JdbcClient jdbc;

    public FileService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void save(String kind, Long refId, PhotoCheck.Photo photo, Long userId) {
        jdbc.sql("INSERT INTO stored_file (kind, ref_id, mime, data, sha256, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)")
                .param(kind).param(refId).param(photo.mime()).param(photo.bytes()).param(photo.sha256())
                .param(userId).update();
    }

    public Map<String, Object> load(String kind, Long refId) {
        List<Map<String, Object>> rows = jdbc.sql("SELECT mime, data FROM stored_file WHERE kind = ? AND ref_id = ?"
                + " ORDER BY id DESC LIMIT 1").param(kind).param(refId).query().listOfRows();
        if (rows.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "No photo is attached");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mime", rows.get(0).get("mime"));
        out.put("dataBase64", Base64.getEncoder().encodeToString((byte[]) rows.get(0).get("data")));
        return out;
    }

    /**
     * Another need whose proof is exactly the same photo, or null. Needs that were posted together share one
     * photo on purpose, so they are not counted.
     */
    public Long sameProofElsewhere(Long needId) {
        List<Long> other = jdbc.sql("SELECT min(b.ref_id) FROM stored_file a JOIN stored_file b"
                        + " ON b.sha256 = a.sha256 AND b.kind = a.kind AND b.ref_id <> a.ref_id"
                        + " JOIN need x ON x.id = a.ref_id JOIN need y ON y.id = b.ref_id"
                        + " WHERE a.kind = 'NEED_PROOF' AND a.ref_id = ?"
                        + " AND (x.batch_id IS NULL OR y.batch_id IS NULL OR x.batch_id <> y.batch_id)")
                .param(needId).query(Long.class).list();
        return other.isEmpty() ? null : other.get(0);
    }

    /** Another record of the same kind that used exactly the same photo, or null. */
    public Long sameFileElsewhere(String kind, Long refId) {
        List<Long> other = jdbc.sql("SELECT min(b.ref_id) FROM stored_file a JOIN stored_file b"
                        + " ON b.sha256 = a.sha256 AND b.kind = a.kind AND b.ref_id <> a.ref_id"
                        + " WHERE a.kind = ? AND a.ref_id = ?")
                .param(kind).param(refId).query(Long.class).list();
        return other.isEmpty() ? null : other.get(0);
    }
}
