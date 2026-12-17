package com.amnex.uc61.web;

import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class ErrorHandler {
    private static final Logger log = LoggerFactory.getLogger(ErrorHandler.class);

    @ExceptionHandler(ApiException.class)
    public ResponseEntity<Map<String, Object>> api(ApiException e) {
        return body(e.getStatus(), e.getMessage());
    }

    @ExceptionHandler(org.springframework.http.converter.HttpMessageNotReadableException.class)
    public ResponseEntity<Map<String, Object>> badJson(Exception e) {
        return body(HttpStatus.BAD_REQUEST, "The request data is not valid");
    }

    @ExceptionHandler(org.springframework.web.servlet.resource.NoResourceFoundException.class)
    public ResponseEntity<Map<String, Object>> notFound(Exception e) {
        return body(HttpStatus.NOT_FOUND, "Not found");
    }

    /** A number was expected in the address or in a parameter and something else arrived. */
    @ExceptionHandler(org.springframework.beans.TypeMismatchException.class)
    public ResponseEntity<Map<String, Object>> wrongType(Exception e) {
        return body(HttpStatus.BAD_REQUEST, "The request is not valid");
    }

    /**
     * Anything unexpected. The person sees a short message with the kind of error; the details go to the
     * server log only, so nothing about the inside of the system leaks out.
     */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, Object>> other(Exception e) {
        if (e instanceof org.springframework.web.ErrorResponse known) {
            // A wrong address, method or parameter: answer with the matching 4xx code.
            int code = known.getStatusCode().value();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("status", code);
            m.put("error", "The request is not valid");
            return ResponseEntity.status(code).body(m);
        }
        log.error("Unexpected error", e);
        return body(HttpStatus.INTERNAL_SERVER_ERROR, "Something went wrong (" + e.getClass().getSimpleName()
                + "). Please try again.");
    }

    private ResponseEntity<Map<String, Object>> body(HttpStatus status, String message) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("status", status.value());
        m.put("error", message);
        return ResponseEntity.status(status.value()).body(m);
    }
}
