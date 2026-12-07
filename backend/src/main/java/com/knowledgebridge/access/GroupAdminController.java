package com.knowledgebridge.access;

import com.knowledgebridge.access.GroupAdminService.Capabilities;
import com.knowledgebridge.access.GroupAdminService.GroupView;
import com.knowledgebridge.access.GroupAdminService.Member;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** ADMIN only (SecurityConfig covers /api/admin/**). Responses never contain group tokens. */
@RestController
@RequestMapping("/api/admin/groups")
public class GroupAdminController {
  public record GroupInput(String id, String name, String description) {}

  public record MemberChange(List<Long> add, List<Long> remove) {}

  public record MemberMove(String to, List<Long> people) {}

  private final GroupAdminService groups;
  private final AccessService access;

  public GroupAdminController(GroupAdminService groups, AccessService access) {
    this.groups = groups;
    this.access = access;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  @GetMapping
  List<GroupView> list() {
    admin();
    return groups.list();
  }

  @GetMapping("/capabilities")
  Capabilities capabilities() {
    admin();
    return groups.capabilities();
  }

  @PostMapping
  ResponseEntity<GroupView> create(@RequestBody GroupInput input) {
    return ResponseEntity.status(HttpStatus.CREATED).body(groups.create(admin(), input.id(), input.name(), input.description()));
  }

  @PutMapping("/{id}")
  GroupView update(@PathVariable String id, @RequestBody GroupInput input) {
    return groups.update(admin(), id, input.name(), input.description());
  }

  @PostMapping("/{id}/trash")
  ResponseEntity<Void> trash(@PathVariable String id) {
    groups.trash(admin(), id);
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/{id}/restore")
  GroupView restore(@PathVariable String id) {
    return groups.restore(admin(), id);
  }

  /** Permanent deletion; the SPA offers it from Trash, with the identifier typed back. */
  @DeleteMapping("/{id}")
  ResponseEntity<Void> delete(@PathVariable String id, @RequestParam(defaultValue = "") String confirm) {
    groups.delete(admin(), id, confirm);
    return ResponseEntity.noContent().build();
  }

  @GetMapping("/{id}/members")
  List<Member> members(@PathVariable String id) {
    admin();
    return groups.members(id);
  }

  @PutMapping("/{id}/members")
  List<Member> changeMembers(@PathVariable String id, @RequestBody MemberChange change) {
    return groups.changeMembers(admin(), id, change.add(), change.remove());
  }

  @PostMapping("/{id}/move-members")
  ResponseEntity<Void> move(@PathVariable String id, @RequestBody MemberMove move) {
    groups.moveMembers(admin(), id, move.to(), move.people());
    return ResponseEntity.noContent().build();
  }
}
