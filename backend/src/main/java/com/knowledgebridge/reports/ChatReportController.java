package com.knowledgebridge.reports;

import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.reports.ChatReportService.Input;
import com.knowledgebridge.reports.ChatReportService.View;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Wire shape follows frontend/src/services/modelReportService.ts. */
@RestController
@RequestMapping("/api/reports")
public class ChatReportController {
  public record Review(String status, String resolution) {}

  private final ChatReportService reports;

  public ChatReportController(ChatReportService reports) {
    this.reports = reports;
  }

  @GetMapping
  List<View> list() {
    return reports.list(CurrentUser.require());
  }

  @PostMapping
  ResponseEntity<View> submit(@RequestBody Input input) {
    return ResponseEntity.status(HttpStatus.CREATED).body(reports.submit(CurrentUser.require(), input));
  }

  @PutMapping("/{id}/review")
  View review(@PathVariable String id, @RequestBody Review review) {
    return reports.review(CurrentUser.require(), id, review.status(), review.resolution());
  }
}
