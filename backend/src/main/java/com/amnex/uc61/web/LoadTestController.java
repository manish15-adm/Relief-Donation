package com.amnex.uc61.web;
import java.util.Map;
import com.amnex.uc61.security.AuthService;
import com.amnex.uc61.security.CurrentUser;
import com.amnex.uc61.service.LoadTestService;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api/admin/load-tests")
public class LoadTestController {
    private final LoadTestService service;
    public LoadTestController(LoadTestService service){this.service=service;}
    @GetMapping public Map<String,Object> status(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user){
        AuthService.requireRole(user,"ADMIN");return service.status();
    }
    @PostMapping public Map<String,Object> start(@RequestAttribute(CurrentUser.REQUEST_ATTRIBUTE) CurrentUser user,@RequestBody LoadTestService.Request request){
        AuthService.requireRole(user,"ADMIN");return Map.of("id",service.start(user,request));
    }
}
