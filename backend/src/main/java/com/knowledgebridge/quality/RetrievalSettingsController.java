package com.knowledgebridge.quality;

import com.knowledgebridge.web.AppSettings;
import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Knowledge > Maintenance > Search quality: section pages (on by default; a change applies to items as they are indexed,
 * so the panel offers a re-index), the AI reranker (off by default, gated by classification, 20 candidates at most) and
 * the minimum GBrain score (0 = off). Administrators only.
 */
@RestController
public class RetrievalSettingsController {
  /** The three search-quality settings. */
  public record View(boolean sections, boolean rerank, double minScore, Boolean localRerank) {}

  static final String SECTIONS = "retrieval_sections";
  static final String LOCAL_RERANK = "retrieval_local_rerank";

  private final RetrievalTuning tuning;
  private final JdbcClient jdbc;
  private final AccessService access;
  private final AuditService audit;

  /** Plain wiring. */
  public RetrievalSettingsController(RetrievalTuning tuning, JdbcClient jdbc, AccessService access, AuditService audit) {
    this.tuning = tuning;
    this.jdbc = jdbc;
    this.access = access;
    this.audit = audit;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  private View view() {
    boolean sections = AppSettings.flag(jdbc, SECTIONS, true);
    boolean local = AppSettings.flag(jdbc, LOCAL_RERANK, true);
    RetrievalTuning.Settings settings = tuning.settings();
    return new View(sections, settings.rerank(), settings.minScore(), local);
  }

  @GetMapping("/api/admin/retrieval")
  View get() {
    admin();
    return view();
  }

  /** Rejects a minimum score outside 0 to 1. */
  @PutMapping("/api/admin/retrieval")
  View save(@RequestBody View input) {
    KbPrincipal user = admin();
    if (input.minScore() < 0 || input.minScore() > 1 || Double.isNaN(input.minScore())) throw new IllegalArgumentException("minScore");
    AppSettings.put(jdbc, SECTIONS, Boolean.toString(input.sections()));
    if (input.localRerank() != null) {
      AppSettings.put(jdbc, LOCAL_RERANK, Boolean.toString(input.localRerank()));
    }
    tuning.save(new RetrievalTuning.Settings(input.minScore(), input.rerank()));
    audit.record(user.id(), "retrieval.settings", null, "sections=" + input.sections() + " rerank=" + input.rerank() + " minScore=" + input.minScore());
    return view();
  }
}
