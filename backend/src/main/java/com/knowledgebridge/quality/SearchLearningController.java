package com.knowledgebridge.quality;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Feedback on answers (everyone) and the synonym list and feedback review (administrators). */
@RestController
public class SearchLearningController {
  /** Body of a feedback entry. */
  public record FeedbackInput(String question, String kind, String documentId, String comment) {}

  /** Body of a synonym. */
  public record SynonymInput(String expansion) {}

  private final SearchLearning learning;
  private final AccessService access;

  /** Plain wiring. */
  public SearchLearningController(SearchLearning learning, AccessService access) {
    this.learning = learning;
    this.access = access;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  @PostMapping("/api/query/feedback")
  ResponseEntity<Void> feedback(@RequestBody FeedbackInput input) {
    learning.feedback(CurrentUser.require(), input.question(), input.kind(), input.documentId(), input.comment());
    return ResponseEntity.noContent().build();
  }

  @GetMapping("/api/admin/search-feedback")
  Map<String, Object> review(@RequestParam(defaultValue = "not_helpful") String kind) {
    admin();
    return Map.of("counts", learning.counts(), "items", learning.recent(kind, 100));
  }

  @GetMapping("/api/admin/synonyms")
  List<SearchLearning.Synonym> synonyms() {
    admin();
    return learning.synonyms();
  }

  @PutMapping("/api/admin/synonyms/{term}")
  List<SearchLearning.Synonym> save(@PathVariable String term, @RequestBody SynonymInput input) {
    learning.saveSynonym(admin(), term, input.expansion());
    return learning.synonyms();
  }

  @DeleteMapping("/api/admin/synonyms/{term}")
  List<SearchLearning.Synonym> remove(@PathVariable String term) {
    learning.removeSynonym(admin(), term);
    return learning.synonyms();
  }
}
