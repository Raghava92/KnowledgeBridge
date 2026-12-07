package com.knowledgebridge.access;

import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.gbrain.GroupProvisioner;
import com.knowledgebridge.gbrain.GroupTokens;
import com.knowledgebridge.secret.SecretCipher;
import com.knowledgebridge.web.NotFoundException;
import java.time.OffsetDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Knowledge groups. A group is a GBrain source with its own token, so creating or deleting one runs the host
 * provisioning script (search is unavailable for a few seconds while it runs). Creating a group saves it at once and
 * prepares its search source in the background, one group at a time (GBrain allows one writer), because the script
 * stops and restarts the search service and can take a minute. Membership edits take effect immediately because access
 * is computed from the database on every request.
 */
@Service
public class GroupAdminService {
  private static final Logger log = LoggerFactory.getLogger(GroupAdminService.class);

  public record GroupView(String id, String name, String description, boolean system, long members, long documents,
      long trashed, boolean ready, String createdAt, boolean preparing) {}

  public record Member(String id, String email, String name, String role, boolean enabled) {}

  public record Capabilities(boolean groupProvisioning) {}

  private final JdbcClient jdbc;
  private final GroupProvisioner provisioner;
  private final GroupTokens tokens;
  private final SecretCipher cipher;
  private final AuditService audit;
  /** Search sources being prepared, by group id; the list shows these groups as preparing. */
  private final Map<String, FutureTask<Void>> preparing = new ConcurrentHashMap<>();
  private final ExecutorService provisioning = Executors.newSingleThreadExecutor(task -> {
    Thread thread = new Thread(task, "group-provisioning");
    thread.setDaemon(true);
    return thread;
  });
  /** How long deleting a group waits for its search source to finish being prepared. */
  private static final long PREPARE_WAIT_SECONDS = 240;

  public GroupAdminService(JdbcClient jdbc, GroupProvisioner provisioner, GroupTokens tokens, SecretCipher cipher, AuditService audit) {
    this.jdbc = jdbc;
    this.provisioner = provisioner;
    this.tokens = tokens;
    this.cipher = cipher;
    this.audit = audit;
  }

  public Capabilities capabilities() {
    return new Capabilities(provisioner.available() && cipher.available());
  }

  public List<GroupView> list() {
    long users = jdbc.sql("SELECT count(*) FROM users WHERE deleted_at IS NULL").query(Long.class).single();
    return jdbc.sql("""
        SELECT g.id, g.name, g.description, g.system, g.created_at,
               (SELECT count(*) FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = g.id AND u.deleted_at IS NULL) AS members,
               (SELECT count(*) FROM documents d WHERE d.group_id = g.id AND d.deleted_at IS NULL) AS documents,
               (SELECT count(*) FROM documents d WHERE d.group_id = g.id AND d.deleted_at IS NOT NULL) AS trashed
          FROM access_groups g WHERE g.deleted_at IS NULL ORDER BY g.system DESC, g.id""")
        .query((rs, i) -> new GroupView(rs.getString("id"), rs.getString("name"), rs.getString("description"),
            rs.getBoolean("system"), rs.getBoolean("system") ? users : rs.getLong("members"), rs.getLong("documents"),
            rs.getLong("trashed"), tokens.has(rs.getString("id")),
            rs.getObject("created_at", OffsetDateTime.class).toInstant().toString(), preparing.containsKey(rs.getString("id")))).list();
  }

  public record TrashedGroup(String id, String name, String description, long members, long documents, long trashed,
      String trashedAt, String purgeAt, boolean purgeable) {}

  /**
   * Groups in Trash. A group that still holds knowledge (including knowledge in Knowledge Trash) is never deleted
   * automatically: move or delete that knowledge first.
   */
  public List<TrashedGroup> trashedGroups(int retentionDays) {
    return jdbc.sql("""
        SELECT g.id, g.name, g.description, g.deleted_at,
               (SELECT count(*) FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = g.id AND u.deleted_at IS NULL) AS members,
               (SELECT count(*) FROM documents d WHERE d.group_id = g.id AND d.deleted_at IS NULL) AS documents,
               (SELECT count(*) FROM documents d WHERE d.group_id = g.id AND d.deleted_at IS NOT NULL) AS trashed
          FROM access_groups g WHERE g.deleted_at IS NOT NULL ORDER BY g.deleted_at DESC""")
        .query((rs, i) -> {
          OffsetDateTime at = rs.getObject("deleted_at", OffsetDateTime.class);
          return new TrashedGroup(rs.getString("id"), rs.getString("name"), rs.getString("description"), rs.getLong("members"),
              rs.getLong("documents"), rs.getLong("trashed"), at.toInstant().toString(), at.plusDays(retentionDays).toInstant().toString(),
              rs.getLong("documents") + rs.getLong("trashed") == 0);
        }).list();
  }

  /** Hides the group and takes away everyone's access to it. Members, documents, token and source are all kept. */
  public void trash(KbPrincipal actor, String id) {
    editable(id);
    jdbc.sql("UPDATE access_groups SET deleted_at = now() WHERE id = :id AND deleted_at IS NULL").param("id", id).update();
    audit.record(actor.id(), "group.trash", id, null);
  }

  public GroupView restore(KbPrincipal actor, String id) {
    int changed = jdbc.sql("UPDATE access_groups SET deleted_at = NULL WHERE id = :id AND deleted_at IS NOT NULL AND NOT system")
        .param("id", id).update();
    if (changed == 0) throw new NotFoundException();
    audit.record(actor.id(), "group.restore", id, null);
    return view(id);
  }

  private GroupView view(String id) {
    return list().stream().filter(g -> g.id().equals(id)).findFirst().orElseThrow(NotFoundException::new);
  }

  private static String cleanName(String name) {
    String value = name == null ? "" : name.strip();
    if (value.isEmpty() || value.length() > 120) throw new Rejected("name");
    return value;
  }

  private static String cleanDescription(String description) {
    String value = description == null ? "" : description.strip();
    if (value.length() > 500) throw new Rejected("description");
    return value;
  }

  private GroupView existing(String id) {
    return view(id);
  }

  private GroupView editable(String id) {
    GroupView group = existing(id);
    if (group.system()) throw new Rejected("system-group");
    return group;
  }

  /**
   * Saves the group at once (not ready: no search token yet) and prepares its search source in the background. People
   * can be added straight away; the group becomes ready when the source exists. When provisioning is not configured or
   * fails, the group stays not ready, and saving it again retries.
   */
  public GroupView create(KbPrincipal actor, String id, String name, String description) {
    if (id == null || !GroupProvisioner.GROUP_ID.matcher(id).matches()) throw new Rejected("group-id");
    String cleanName = cleanName(name);
    String cleanDescription = cleanDescription(description);
    if (jdbc.sql("SELECT count(*) FROM access_groups WHERE id = :id").param("id", id).query(Long.class).single() > 0) {
      throw new Rejected("group-exists");
    }
    if (!cipher.available()) throw new Rejected("secret-storage-unavailable");
    jdbc.sql("INSERT INTO access_groups(id, name, description) VALUES (:id, :n, :d)")
        .param("id", id).param("n", cleanName).param("d", cleanDescription).update();
    boolean started = prepare(actor, id);
    audit.record(actor.id(), "group.create", id, cleanName + (started ? "" : " (search source pending)"));
    return view(id);
  }

  /** Starts preparing the group's search source unless provisioning is unavailable or it is already being prepared. */
  private boolean prepare(KbPrincipal actor, String id) {
    if (!provisioner.available() || !cipher.available() || tokens.has(id)) return false;
    FutureTask<Void> task = new FutureTask<>(() -> {
      try {
        String token = provisioner.create(id);
        boolean exists = jdbc.sql("SELECT count(*) FROM access_groups WHERE id = :id").param("id", id).query(Long.class).single() > 0;
        if (exists) tokens.store(id, token);
        else provisioner.remove(id);
      } catch (GroupProvisioner.ProvisioningFailed e) {
        log.warn("Group {} has no search source yet: {}", id, e.getMessage());
        audit.record(actor.id(), "group.prepare-failed", id, e.getMessage());
      } catch (RuntimeException e) {
        log.warn("Group {} search source could not be saved", id, e);
      } finally {
        preparing.remove(id);
      }
    }, null);
    if (preparing.putIfAbsent(id, task) != null) return true;
    provisioning.execute(task);
    return true;
  }

  /** Waits for a group's search source to finish being prepared, so the provisioning script never runs twice at once. */
  private void awaitPrepared(String id) {
    FutureTask<Void> task = preparing.get(id);
    if (task == null) return;
    try {
      task.get(PREPARE_WAIT_SECONDS, TimeUnit.SECONDS);
    } catch (TimeoutException e) {
      throw new Rejected("group-preparing");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new Rejected("group-preparing");
    } catch (java.util.concurrent.ExecutionException e) {
      log.warn("Group {} preparation ended with an error", id, e.getCause());
    }
  }

  public GroupView update(KbPrincipal actor, String id, String name, String description) {
    editable(id);
    jdbc.sql("UPDATE access_groups SET name = :n, description = :d WHERE id = :id")
        .param("n", cleanName(name)).param("d", cleanDescription(description)).param("id", id).update();
    audit.record(actor.id(), "group.update", id, name);
    // A group without a search source (provisioning failed or was not set up then) gets another try when saved.
    prepare(actor, id);
    return view(id);
  }

  /**
   * Permanently deletes a group (from Trash or directly) after its identifier is typed back. Only an empty group can go:
   * documents, including trashed ones, would otherwise be orphaned in its source.
   */
  @Transactional
  public void delete(KbPrincipal actor, String id, String confirm) {
    boolean system = jdbc.sql("SELECT system FROM access_groups WHERE id = :id").param("id", id).query(Boolean.class)
        .optional().orElseThrow(NotFoundException::new);
    if (system) throw new Rejected("system-group");
    if (!id.equals(confirm)) throw new Rejected("confirmation");
    boolean sourceRemoved = remove(id);
    audit.record(actor.id(), "group.delete", id, sourceRemoved ? "source removed" : "no search source to remove");
  }

  /** Deletes groups that have been in Trash longer than the retention period and hold no knowledge. */
  public int purgeExpired(int retentionDays) {
    int purged = 0;
    for (String id : jdbc.sql("""
        SELECT g.id FROM access_groups g
         WHERE g.deleted_at IS NOT NULL AND NOT g.system AND g.deleted_at < now() - make_interval(days => :d)
           AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.group_id = g.id)""")
        .param("d", retentionDays).query(String.class).list()) {
      try {
        boolean sourceRemoved = remove(id);
        audit.record(null, "group.purge", id, "retention elapsed; " + (sourceRemoved ? "source removed" : "no search source to remove"));
        purged++;
      } catch (Rejected e) {
        log.warn("Group {} was not purged: {}", id, e.getMessage());
      }
    }
    return purged;
  }

  private void requireDeletable(String id) {
    var row = jdbc.sql("""
        SELECT g.system, (SELECT count(*) FROM documents d WHERE d.group_id = g.id) AS documents
          FROM access_groups g WHERE g.id = :id""").param("id", id)
        .query((rs, i) -> new Object[] {rs.getBoolean(1), rs.getLong(2)}).optional().orElseThrow(NotFoundException::new);
    if ((boolean) row[0]) throw new Rejected("system-group");
    if ((long) row[1] > 0) throw new Rejected("group-not-empty");
  }

  /**
   * Removes the GBrain source (when provisioning is configured and the group ever got one), then the rows. Returns whether
   * a source was removed. A group whose search source was never created is deleted without calling the script.
   */
  private boolean remove(String id) {
    requireDeletable(id);
    awaitPrepared(id);
    boolean sourceRemoved = false;
    if (provisioner.available() && tokens.has(id)) {
      try {
        provisioner.remove(id);
        sourceRemoved = true;
      } catch (GroupProvisioner.ProvisioningFailed e) {
        throw new Rejected("provisioning-failed");
      }
    }
    jdbc.sql("DELETE FROM group_members WHERE group_id = :id").param("id", id).update();
    jdbc.sql("DELETE FROM access_groups WHERE id = :id").param("id", id).update();
    tokens.forget(id);
    return sourceRemoved;
  }

  public List<Member> members(String id) {
    GroupView group = existing(id);
    String sql = group.system()
        ? "SELECT id, username, display_name, role, enabled FROM users WHERE deleted_at IS NULL ORDER BY display_name, id"
        : "SELECT u.id, u.username, u.display_name, u.role, u.enabled FROM users u JOIN group_members m ON m.user_id = u.id WHERE m.group_id = :g AND u.deleted_at IS NULL ORDER BY u.display_name, u.id";
    var statement = jdbc.sql(sql);
    if (!group.system()) statement = statement.param("g", id);
    return statement.query((rs, i) -> new Member(Long.toString(rs.getLong(1)), rs.getString(2), rs.getString(3), rs.getString(4), rs.getBoolean(5))).list();
  }

  private long knownUser(long id) {
    if (jdbc.sql("SELECT count(*) FROM users WHERE id = :id AND deleted_at IS NULL").param("id", id).query(Long.class).single() == 0) throw new Rejected("unknown-person");
    return id;
  }

  @Transactional
  public List<Member> changeMembers(KbPrincipal actor, String id, List<Long> add, List<Long> remove) {
    editable(id);
    Set<Long> toAdd = new LinkedHashSet<>(add == null ? List.of() : add);
    Set<Long> toRemove = new LinkedHashSet<>(remove == null ? List.of() : remove);
    for (long user : toAdd) {
      knownUser(user);
      jdbc.sql("INSERT INTO group_members(group_id, user_id) VALUES (:g, :u) ON CONFLICT DO NOTHING").param("g", id).param("u", user).update();
    }
    for (long user : toRemove) {
      jdbc.sql("DELETE FROM group_members WHERE group_id = :g AND user_id = :u").param("g", id).param("u", user).update();
    }
    audit.record(actor.id(), "group.members", id, "+" + toAdd.size() + " -" + toRemove.size());
    return members(id);
  }

  /** Moves people out of one group and into another in a single step. */
  @Transactional
  public void moveMembers(KbPrincipal actor, String from, String to, List<Long> people) {
    editable(from);
    editable(to);
    if (from.equals(to)) throw new Rejected("same-group");
    if (people == null || people.isEmpty()) throw new Rejected("nobody-selected");
    for (long user : new LinkedHashSet<>(people)) {
      knownUser(user);
      jdbc.sql("DELETE FROM group_members WHERE group_id = :g AND user_id = :u").param("g", from).param("u", user).update();
      jdbc.sql("INSERT INTO group_members(group_id, user_id) VALUES (:g, :u) ON CONFLICT DO NOTHING").param("g", to).param("u", user).update();
    }
    audit.record(actor.id(), "group.move-members", from + " -> " + to, people.size() + " person(s)");
  }
}
