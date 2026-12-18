package com.amnex.uc61.web;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;

/** Public read-only requirements. Deliberately excludes contacts, proof, precise coordinates, donors and transport. */
@RestController
@RequestMapping("/api/public/needs")
public class PublicNeedsController {
    private final JdbcClient jdbc;
    public PublicNeedsController(JdbcClient jdbc){this.jdbc=jdbc;}
    @GetMapping
    public List<Map<String,Object>> needs(@RequestParam(name="offset",defaultValue="0") int offset){
        return jdbc.sql("""
            SELECT n.id,c.name AS "campName",c.district,i.name AS "itemName",i.unit,
                n.quantity-n.allocated AS remaining,n.priority
            FROM need n JOIN camp c ON c.id=n.camp_id JOIN item i ON i.code=n.item_code
            WHERE n.status='VERIFIED' AND c.status='VERIFIED' AND n.quantity>n.allocated
            ORDER BY CASE n.priority WHEN 'HIGH' THEN 0 WHEN 'MEDIUM' THEN 1 ELSE 2 END,c.district,n.id
            LIMIT 100 OFFSET ?
            """).param(Math.max(0,offset)).query().listOfRows();
    }
}
