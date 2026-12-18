package com.amnex.uc61.web;
import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.service.TrackingService;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/tracking")
public class TrackingController {
    private final TrackingService service;
    public TrackingController(TrackingService service) { this.service=service; }
    public record Scan(String code) {}
    public record Pin(String code,Boolean acknowledged) {}
    public record Proof(String pin,String photo,Boolean acknowledged) {}
    public record Location(String session,Double lat,Double lon,Double accuracy) {}
    public record Capacity(Integer capacity) {}
    @GetMapping("/{id}") public Map<String,Object> view(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser u,@PathVariable("id") Long id){return service.view(u,id);}
    @PostMapping("/{id}/pickup") public Map<String,Object> pickup(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser u,@PathVariable("id") Long id,@RequestBody Scan r){return service.pickup(u,id,r.code());}
    @PostMapping("/{id}/pin") public Map<String,Object> pin(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser u,@PathVariable("id") Long id,@RequestBody Pin r){return service.issuePin(u,id,r.code(),Boolean.TRUE.equals(r.acknowledged()));}
    @PostMapping("/{id}/proof") public Map<String,Object> proof(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser u,@PathVariable("id") Long id,@RequestBody Proof r){return service.prove(u,id,r.pin(),r.photo(),Boolean.TRUE.equals(r.acknowledged()));}
    @GetMapping("/{id}/photo") public Map<String,Object> photo(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser u,@PathVariable("id") Long id){return service.photo(u,id);}
    @PostMapping("/{id}/location/start") public Map<String,Object> start(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser u,@PathVariable("id") Long id){return service.startLocation(u,id);}
    @PostMapping("/{id}/location") public Map<String,Object> location(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser u,@PathVariable("id") Long id,@RequestBody Location r){return service.location(u,id,r.session(),r.lat(),r.lon(),r.accuracy());}
    @DeleteMapping("/{id}/location") public Map<String,Object> stop(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser u,@PathVariable("id") Long id,@RequestParam("session") String session){return service.stop(u,id,session);}
    @GetMapping("/operations") public Map<String,Object> operations(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser u){return service.operations(u);}
    @PostMapping("/capacity/{id}") public Map<String,Object> capacity(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser u,@PathVariable("id") Long id,@RequestBody Capacity r){return service.capacity(u,id,r.capacity());}
}
