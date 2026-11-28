package io.ramio.check;

import io.ramio.website.WebsiteProblemException;
import io.ramio.analytics.AnalyticsProblemException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.dao.DataAccessException;
import org.springframework.transaction.TransactionException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class CheckExceptionHandler {
    @ExceptionHandler(AnalyticsProblemException.class)
    ProblemDetail analyticsProblem(AnalyticsProblemException exception) {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, exception.getMessage());
        problem.setTitle("Invalid analytics request");
        problem.setProperty("code", "INVALID_ANALYTICS_REQUEST");
        return problem;
    }

    @ExceptionHandler(WebsiteProblemException.class)
    ProblemDetail websiteProblem(WebsiteProblemException exception) {
        var problem = ProblemDetail.forStatusAndDetail(exception.status(), exception.getMessage());
        problem.setTitle("Website request failed");
        problem.setProperty("code", exception.code());
        return problem;
    }

    @ExceptionHandler({DataAccessException.class, TransactionException.class})
    ResponseEntity<ProblemDetail> storageFailure() {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE,
                "The database is temporarily unavailable. Please try again shortly.");
        problem.setTitle("Storage unavailable");
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).header("Retry-After", "1").body(problem);
    }

    @ExceptionHandler(MonitoringBusyException.class)
    ResponseEntity<ProblemDetail> busy(MonitoringBusyException exception) {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE, exception.getMessage());
        problem.setTitle("Monitoring busy");
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).header("Retry-After", "1").body(problem);
    }

    @ExceptionHandler(InvalidTargetException.class)
    ProblemDetail invalidTarget(InvalidTargetException exception, HttpServletRequest request) {
        if (request.getRequestURI().startsWith("/api/websites")) {
            return websiteProblem(WebsiteProblemException.invalid(exception.getMessage()));
        }
        return problem(exception.getMessage());
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ProblemDetail invalidParameter() {
        var problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "A path or query parameter has an invalid type.");
        problem.setTitle("Invalid request parameter");
        problem.setProperty("code", "INVALID_PARAMETER");
        return problem;
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ProblemDetail invalidRequest() {
        return problem("The url field is required and must contain at most 2048 characters.");
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ProblemDetail malformedJson(HttpServletRequest request) {
        if (request.getRequestURI().startsWith("/api/websites")) {
            return websiteProblem(WebsiteProblemException.invalid("Provide a valid JSON object with the supported fields."));
        }
        return problem("Provide a JSON object with a string url field.");
    }

    private ProblemDetail problem(String detail) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, detail);
        problem.setTitle("Invalid check request");
        return problem;
    }
}
