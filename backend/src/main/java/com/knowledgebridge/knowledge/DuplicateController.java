package com.knowledgebridge.knowledge;

import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.ingest.IngestionService;
import com.knowledgebridge.ingest.ParseException;
import com.knowledgebridge.ingest.ParserRegistry;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** Admin only: the /api/admin path rule in SecurityConfig covers this controller. */
@RestController
@RequestMapping("/api/admin/duplicates")
public class DuplicateController {
  /** Text sent for a check: the longest note the form accepts, so a check never costs more than a save would. */
  static final int MAX_CHECK_CHARS = 1_000_000;

  record IgnoreRequest(@NotBlank @Size(max = 64) String hash) {}

  record KeepRequest(@NotBlank @Size(max = 64) String hash, @NotNull UUID keepId) {}

  record PairRequest(@NotNull UUID first, @NotNull UUID second) {}

  record KeepPairRequest(@NotNull UUID keepId, @NotNull UUID otherId) {}

  record CheckRequest(@NotNull @Size(max = MAX_CHECK_CHARS) String text) {}

  private final DuplicateService service;

  public DuplicateController(DuplicateService service) {
    this.service = service;
  }

  /** Exact groups and near-duplicate pairs waiting for a decision; {@code count} adds both. */
  @GetMapping
  Map<String, Object> list() {
    List<DuplicateService.Cluster> clusters = service.clusters();
    List<DuplicateService.Pair> similar = service.similarPairs();
    return Map.of("count", clusters.size() + similar.size(), "clusters", clusters, "similar", similar);
  }

  @PostMapping("/ignore")
  Map<String, Boolean> ignore(@Valid @RequestBody IgnoreRequest body) {
    service.ignore(body.hash(), CurrentUser.require().id());
    return Map.of("ok", true);
  }

  @PostMapping("/keep")
  Map<String, Integer> keep(@Valid @RequestBody KeepRequest body) {
    return Map.of("trashed", service.keep(body.hash(), body.keepId(), CurrentUser.require().id()));
  }

  @PostMapping("/ignore-pair")
  Map<String, Boolean> ignorePair(@Valid @RequestBody PairRequest body) {
    service.ignorePair(body.first(), body.second(), CurrentUser.require().id());
    return Map.of("ok", true);
  }

  @PostMapping("/keep-pair")
  Map<String, Boolean> keepPair(@Valid @RequestBody KeepPairRequest body) {
    service.keepOfPair(body.keepId(), body.otherId(), CurrentUser.require().id());
    return Map.of("ok", true);
  }

  @GetMapping("/compare")
  Map<String, Object> compare(@RequestParam UUID first, @RequestParam UUID second) {
    return service.compare(first, second);
  }

  /** Before a note is saved: does this text already exist, exactly or nearly? */
  @PostMapping("/check")
  Map<String, Object> check(@Valid @RequestBody CheckRequest body) {
    return Map.of("matches", service.check(body.text()));
  }

  /** Before a file is saved: the file is read the way ingestion would read it, then compared. An unreadable file has no matches. */
  @PostMapping("/check-file")
  Map<String, Object> checkFile(@RequestParam("file") MultipartFile file) throws IOException {
    try {
      String type = ParserRegistry.typeFor(file.getOriginalFilename());
      if (file.getSize() > IngestionService.MAX_BYTES) return Map.of("matches", List.of());
      return Map.of("matches", service.check(ParserRegistry.parse(type, file.getBytes())));
    } catch (ParseException e) {
      return Map.of("matches", List.of(), "unreadable", e.code());
    }
  }
}
