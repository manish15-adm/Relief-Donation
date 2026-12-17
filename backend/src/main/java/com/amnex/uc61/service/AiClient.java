package com.amnex.uc61.service;

import com.amnex.uc61.web.ApiException;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

/**
 * The only door to the internal Python AI service (classification, matching, redirect messages, simulation).
 * The AI service in turn is the only part that talks to the approved AI model, so the model is reached through
 * one gateway. The connection details saved in the Admin screen are passed along with each call.
 */
@Service
public class AiClient {
    private static final Logger log = LoggerFactory.getLogger(AiClient.class);
    private final RestClient client;

    public AiClient(@Value("${app.ai-service-url}") String baseUrl,
                    @Value("${app.ai-service-token:}") String token) {
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build());
        factory.setReadTimeout(Duration.ofSeconds(110));
        this.client = RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(factory)
                .defaultHeader("X-Service-Token", token == null ? "" : token)
                .build();
    }

    public Map<String, Object> classifyText(String text, Map<String, Object> llm) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("text", text);
        return post("/classify", withLlm(body, llm));
    }

    public Map<String, Object> classifyImage(String imageBase64, String mimeType, String note,
                                             Map<String, Object> llm) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("imageBase64", imageBase64);
        body.put("mimeType", mimeType == null ? "image/jpeg" : mimeType);
        body.put("note", note == null ? "" : note);
        return post("/classify-image", withLlm(body, llm));
    }

    public Map<String, Object> match(List<Map<String, Object>> lines, List<Map<String, Object>> needs,
                                     double donorLat, double donorLon, boolean corporate) {
        return post("/match", Map.of(
                "lines", lines, "needs", needs,
                "donorLat", donorLat, "donorLon", donorLon, "corporate", corporate));
    }

    /** A polite message for items that cannot be used, and which open needs to suggest instead. */
    public Map<String, Object> redirect(String language, List<Map<String, Object>> rejected,
                                        List<Map<String, Object>> openNeeds, Map<String, Object> llm) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("language", language == null ? "en" : language);
        body.put("rejected", rejected);
        body.put("openNeeds", openNeeds);
        return post("/redirect", withLlm(body, llm));
    }

    public Map<String, Object> evaluate(Map<String, Object> llm) {
        return post("/evaluate", withLlm(new LinkedHashMap<>(), llm));
    }

    public Map<String, Object> llmTest(Map<String, Object> llm) {
        return post("/llm-test", withLlm(new LinkedHashMap<>(), llm));
    }

    public Map<String, Object> simulate(Map<String, Object> settings) {
        return post("/simulate", settings);
    }

    public Map<String, Object> health() {
        try {
            return get("/health");
        } catch (Exception e) {
            return Map.of("status", "DOWN");
        }
    }

    private static Map<String, Object> withLlm(Map<String, Object> body, Map<String, Object> llm) {
        if (llm != null) {
            body.put("llm", llm);
        }
        return body;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> get(String path) {
        return client.get().uri(path).retrieve().body(Map.class);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> post(String path, Object body) {
        try {
            Map<String, Object> result = client.post().uri(path)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(Map.class);
            if (result == null) {
                throw new IllegalStateException("empty reply");
            }
            return result;
        } catch (Exception e) {
            log.error("AI service call {} failed", path, e);
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                    "The AI service is not responding. Please try again in a minute.");
        }
    }
}
