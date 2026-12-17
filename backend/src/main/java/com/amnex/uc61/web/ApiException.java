package com.amnex.uc61.web;

import org.springframework.http.HttpStatus;

/** An error with a clear message that is shown to the user. */
public class ApiException extends RuntimeException {
    private final HttpStatus status;

    public ApiException(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }

    public HttpStatus getStatus() {
        return status;
    }
}
