package com.knowledgebridge.access;

import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.auth.UserRepository;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

/** Group-to-GBrain-source permissions. Every user is implicitly in kb-all; ADMIN reads every group. */
@Service
public class AccessService {
  public static final String ALL_GROUP = "kb-all";

  private final UserRepository users;
  private final JdbcClient jdbc;

  public AccessService(UserRepository users, JdbcClient jdbc) {
    this.users = users;
    this.jdbc = jdbc;
  }

  public Set<String> permittedSources(KbPrincipal user) {
    Set<String> groups = new LinkedHashSet<>();
    if (user.isAdmin()) {
      groups.addAll(allGroups());
    } else {
      groups.add(ALL_GROUP);
      groups.addAll(users.groupsOf(user.id()));
    }
    return groups;
  }

  public boolean canRead(KbPrincipal user, String groupId) {
    return permittedSources(user).contains(groupId);
  }

  public void requireAdmin(KbPrincipal user) {
    if (!user.isAdmin()) throw new AccessDeniedException("Admin role required");
  }

  public List<String> allGroups() {
    return jdbc.sql("SELECT id FROM access_groups WHERE deleted_at IS NULL ORDER BY id").query(String.class).list();
  }
}
