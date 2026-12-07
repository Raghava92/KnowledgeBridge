package com.knowledgebridge.web;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

@RestControllerAdvice
public class ApiErrors {
  public static ResponseEntity<Map<String, String>> error(HttpStatus status, String code) {
    return ResponseEntity.status(status).body(Map.of("code", code));
  }

  @ExceptionHandler(AccessDeniedException.class)
  ResponseEntity<Map<String, String>> denied() {
    return error(HttpStatus.FORBIDDEN, "forbidden");
  }

  @ExceptionHandler(com.knowledgebridge.models.ModelService.Invalid.class)
  ResponseEntity<Map<String, String>> invalidModel(com.knowledgebridge.models.ModelService.Invalid e) {
    return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("code", e.code(), "reason", String.valueOf(e.getMessage())));
  }

  @ExceptionHandler(com.knowledgebridge.access.Rejected.class)
  ResponseEntity<Map<String, String>> rejected(com.knowledgebridge.access.Rejected e) {
    return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("code", "validation", "reason", String.valueOf(e.getMessage())));
  }

  /** 429 with the group's name, so the person knows whose limit it is and whom to ask. */
  @ExceptionHandler(com.knowledgebridge.budgets.BudgetReached.class)
  ResponseEntity<Map<String, String>> budgetReached(com.knowledgebridge.budgets.BudgetReached e) {
    return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS).body(Map.of("code", "group-budget-reached", "group", e.group()));
  }

  @ExceptionHandler(NotFoundException.class)
  ResponseEntity<Map<String, String>> notFound() {
    return error(HttpStatus.NOT_FOUND, "not-found");
  }

  @ExceptionHandler(com.knowledgebridge.ingest.ParseException.class)
  ResponseEntity<Map<String, String>> unparsable(com.knowledgebridge.ingest.ParseException e) {
    return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("code", "validation", "reason", e.code()));
  }

  @ExceptionHandler({IllegalArgumentException.class, MaxUploadSizeExceededException.class,
      org.springframework.web.bind.MethodArgumentNotValidException.class,
      org.springframework.http.converter.HttpMessageNotReadableException.class})
  ResponseEntity<Map<String, String>> invalid() {
    return error(HttpStatus.BAD_REQUEST, "validation");
  }

  private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(ApiErrors.class);

  @ExceptionHandler(UnavailableException.class)
  ResponseEntity<Map<String, String>> unavailable(UnavailableException e) {
    log.warn("Service unavailable: {} ({})", e.getMessage(), e.getCause() == null ? "no cause" : e.getCause().getMessage());
    Map<String, String> body = new java.util.LinkedHashMap<>();
    body.put("code", e.code());
    // Only administrators see what the AI provider said (for example "model not found"); it contains no request text or key.
    String why = e.getCause() == null ? null : e.getCause().getMessage();
    if (e.code().startsWith("provider-") && why != null && why.contains(": ")) {
      try {
        if (com.knowledgebridge.auth.CurrentUser.require().isAdmin()) body.put("detail", why.substring(why.indexOf(": ") + 2));
      } catch (RuntimeException ignored) {
        // no signed-in user: no detail
      }
    }
    return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).body(body);
  }
}
