package com.amnex.uc61.config;

import com.amnex.uc61.security.AuthInterceptor;
import com.amnex.uc61.security.ActivityAuditInterceptor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfig implements WebMvcConfigurer {
    private final AuthInterceptor authInterceptor;
    private final ActivityAuditInterceptor activityAudit;

    public WebConfig(AuthInterceptor authInterceptor,ActivityAuditInterceptor activityAudit) {
        this.authInterceptor = authInterceptor;
        this.activityAudit=activityAudit;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(activityAudit).addPathPatterns("/api/**");
        registry.addInterceptor(authInterceptor)
                .addPathPatterns("/api/**")
                .excludePathPatterns("/api/auth/login", "/api/auth/donor", "/api/auth/register",
                        "/api/auth/demo-info", "/api/health", "/api/public/needs");
    }
}
