package io.ramio.website;

import org.springframework.http.HttpStatus;

public class WebsiteProblemException extends RuntimeException {
    private final HttpStatus status;
    private final String code;

    public WebsiteProblemException(HttpStatus status, String code, String detail) {
        super(detail);
        this.status = status;
        this.code = code;
    }

    public HttpStatus status() { return status; }
    public String code() { return code; }
    public static WebsiteProblemException invalid(String detail) {
        return new WebsiteProblemException(HttpStatus.BAD_REQUEST, "INVALID_WEBSITE_REQUEST", detail);
    }
    public static WebsiteProblemException conflict(String code, String detail) {
        return new WebsiteProblemException(HttpStatus.CONFLICT, code, detail);
    }
    public static WebsiteProblemException notFound() {
        return new WebsiteProblemException(HttpStatus.NOT_FOUND, "WEBSITE_NOT_FOUND", "The website was not found.");
    }
}
