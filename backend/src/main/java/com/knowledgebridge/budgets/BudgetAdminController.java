package com.knowledgebridge.budgets;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.budgets.GroupBudgets.Budget;
import com.knowledgebridge.web.NotFoundException;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** ADMIN only (SecurityConfig covers /api/admin/**): monthly AI spending limits per group. Every change is audited. */
@RestController
@RequestMapping("/api/admin/budgets")
public class BudgetAdminController {
  /** A new or changed limit; {@code currency} defaults to USD. */
  public record Limit(BigDecimal monthlyLimit, String currency) {}

  private final GroupBudgets budgets;
  private final AccessService access;
  private final AuditService audit;

  public BudgetAdminController(GroupBudgets budgets, AccessService access, AuditService audit) {
    this.budgets = budgets;
    this.access = access;
    this.audit = audit;
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  @GetMapping
  List<Budget> list() {
    admin();
    return budgets.list();
  }

  @PutMapping("/{groupId}")
  Budget set(@PathVariable String groupId, @RequestBody Limit limit) {
    KbPrincipal actor = admin();
    Budget saved = budgets.set(groupId, limit == null ? null : limit.monthlyLimit(), limit == null ? null : limit.currency());
    audit.record(actor.id(), "budget.set", groupId, saved.monthlyLimit().toPlainString() + " " + saved.currency());
    return saved;
  }

  @DeleteMapping("/{groupId}")
  ResponseEntity<Void> remove(@PathVariable String groupId) {
    KbPrincipal actor = admin();
    if (!budgets.remove(groupId)) throw new NotFoundException();
    audit.record(actor.id(), "budget.remove", groupId, null);
    return ResponseEntity.noContent().build();
  }
}
