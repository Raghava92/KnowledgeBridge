package com.knowledgebridge.ops;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import java.time.Duration;
import java.util.Map;
import java.util.function.Supplier;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** ADMIN only (SecurityConfig covers /api/admin/**): the maintenance schedule, its last runs, and a run-now button. */
@RestController
@RequestMapping("/api/admin/maintenance")
public class MaintenanceController {
  private final MaintenanceSchedule schedule;
  private final JobLock lock;
  private final AccessService access;
  private final AuditService audit;

  public MaintenanceController(MaintenanceSchedule schedule, JobLock lock, AccessService access, AuditService audit) {
    this.schedule = schedule;
    this.lock = lock;
    this.access = access;
    this.audit = audit;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  @GetMapping
  Map<String, Object> status() {
    admin();
    return schedule.status();
  }

  /** Runs one job now ({@code reindex} or {@code duplicates}) under the same lease as the schedule. */
  @PostMapping("/{job}/run")
  Map<String, String> run(@PathVariable String job) {
    KbPrincipal actor = admin();
    Supplier<String> work = switch (job) {
      case MaintenanceSchedule.REINDEX -> schedule::reindex;
      case MaintenanceSchedule.DUPLICATES -> schedule::cleanDuplicates;
      default -> throw new Rejected("unknown-job");
    };
    String result = lock.runExclusive(job, Duration.ofMinutes(30), work).orElseThrow(() -> new Rejected("busy"));
    audit.record(actor.id(), "ops.maintenance." + job, null, result);
    return Map.of("job", job, "result", result);
  }
}
