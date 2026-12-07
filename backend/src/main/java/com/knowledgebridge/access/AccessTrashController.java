package com.knowledgebridge.access;

import com.knowledgebridge.access.AccessAdminService.TrashedUser;
import com.knowledgebridge.access.GroupAdminService.TrashedGroup;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** People and groups in Trash with their own retention period (independent of Knowledge Trash). ADMIN only (/api/admin/**). */
@RestController
@RequestMapping("/api/admin/trash")
public class AccessTrashController {
  public record State(int retentionDays, List<TrashedUser> people, List<TrashedGroup> groups) {}

  private final AccessAdminService people;
  private final GroupAdminService groups;
  private final AccessTrashSettings settings;
  private final AccessService access;
  private final AuditService audit;

  public record Retention(int retentionDays) {}

  public AccessTrashController(AccessAdminService people, GroupAdminService groups, AccessTrashSettings settings, AccessService access,
      AuditService audit) {
    this.people = people;
    this.groups = groups;
    this.settings = settings;
    this.access = access;
    this.audit = audit;
  }

  @GetMapping
  State state() {
    access.requireAdmin(CurrentUser.require());
    int days = settings.days();
    return new State(days, people.trashedUsers(days), groups.trashedGroups(days));
  }

  @PutMapping("/retention")
  State retention(@RequestBody Retention body) {
    KbPrincipal actor = CurrentUser.require();
    access.requireAdmin(actor);
    int days = settings.set(body.retentionDays());
    audit.record(actor.id(), "access.trash-retention", null, days + " days");
    return new State(days, people.trashedUsers(days), groups.trashedGroups(days));
  }
}
