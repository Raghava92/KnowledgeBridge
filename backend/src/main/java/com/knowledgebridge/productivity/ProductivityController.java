package com.knowledgebridge.productivity;

import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.productivity.ProductivityService.Person;
import com.knowledgebridge.productivity.ProductivityService.Related;
import com.knowledgebridge.productivity.ProductivityService.RequestView;
import com.knowledgebridge.productivity.ProductivityService.Review;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Wire shapes follow frontend/src/domain/productivity.ts. Authorization lives in {@link ProductivityService}. */
@RestController
@RequestMapping("/api")
public class ProductivityController {


  public record ReviewInput(@NotBlank String sourceId, @NotBlank String ownerId, String dueAt, boolean outdated, boolean markReviewed) {}

  public record RequestInput(@NotBlank @Size(max = 2000) String question, @Size(max = 1000) String context, @NotBlank String assigneeId) {}

  public record RequestUpdate(@NotBlank String status, String resolutionSourceId) {}

  private final ProductivityService service;

  public ProductivityController(ProductivityService service) {
    this.service = service;
  }

  @GetMapping("/people")
  List<Person> people() {
    CurrentUser.require();
    return service.people();
  }

  @GetMapping("/sources/{id}/info")
  Related sourceInfo(@PathVariable String id) {
    return service.sourceInfo(CurrentUser.require(), id);
  }

  @GetMapping("/reviews")
  List<Review> reviews() {
    return service.reviews(CurrentUser.require());
  }

  @PutMapping("/reviews")
  Review saveReview(@Valid @RequestBody ReviewInput in) {
    return service.saveReview(CurrentUser.require(), in.sourceId(), in.ownerId(), in.dueAt(), in.outdated(), in.markReviewed());
  }

  @GetMapping("/requests")
  List<RequestView> requests() {
    return service.requests(CurrentUser.require());
  }

  @PostMapping("/requests")
  ResponseEntity<RequestView> createRequest(@Valid @RequestBody RequestInput in) {
    return ResponseEntity.status(HttpStatus.CREATED).body(service.createRequest(CurrentUser.require(), in.question(), in.context(), in.assigneeId()));
  }

  @PutMapping("/requests/{id}")
  RequestView updateRequest(@PathVariable String id, @Valid @RequestBody RequestUpdate in) {
    return service.updateRequest(CurrentUser.require(), id, in.status(), in.resolutionSourceId());
  }

  @DeleteMapping("/requests/{id}")
  ResponseEntity<Void> deleteRequest(@PathVariable String id) {
    service.deleteRequest(CurrentUser.require(), id);
    return ResponseEntity.noContent().build();
  }
}
