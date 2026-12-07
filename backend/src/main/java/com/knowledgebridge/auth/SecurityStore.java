package com.knowledgebridge.auth;

import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Repository;

/** Persistence for sign-in security: per-account settings, passkey public keys, workspace rules and pending flows. */
@Repository
public class SecurityStore {
  public record Profile(long userId, long revision, boolean passwordEnabled, String mfa, boolean totpEnabled,
      long totpLastStep, byte[] totpSecret, byte[] handle, boolean emailCodeEnabled, String phone, String recoveryEmail,
      boolean secondFactorPassword, boolean secondFactorPasskey, boolean secondFactorEmail, boolean remindersEnabled) {}

  public record Key(long id, long userId, byte[] credentialId, byte[] credentialData, long signCount,
      boolean backupEligible, String name, String storage, OffsetDateTime createdAt) {
    Passkeys.Stored stored() {
      return new Passkeys.Stored(credentialId, credentialData, signCount, backupEligible);
    }
  }

  public record Policy(long revision, boolean allowSynced, boolean allowHardware, boolean forceEmailMfa) {}

  public record Flow(String id, Long userId, String email, String action, String stage, String command, byte[] challenge,
      byte[] secret, int attempts) {}

  private static final SecureRandom RANDOM = new SecureRandom();
  private final JdbcClient jdbc;

  public SecurityStore(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public Profile profile(long userId) {
    byte[] handle = new byte[32];
    RANDOM.nextBytes(handle);
    jdbc.sql("INSERT INTO user_security(user_id, webauthn_handle) VALUES (:u, :h) ON CONFLICT (user_id) DO NOTHING")
        .param("u", userId).param("h", handle).update();
    return jdbc.sql("""
        SELECT user_id, revision, password_enabled, mfa, totp_enabled, totp_last_step, totp_secret, webauthn_handle,
               email_code_enabled, phone, recovery_email, second_factor_password, second_factor_passkey, second_factor_email, reminders_enabled
          FROM user_security WHERE user_id = :u""").param("u", userId)
        .query((rs, i) -> new Profile(rs.getLong(1), rs.getLong(2), rs.getBoolean(3), rs.getString(4), rs.getBoolean(5),
            rs.getLong(6), rs.getBytes(7), rs.getBytes(8), rs.getBoolean(9), rs.getString(10), rs.getString(11),
            rs.getBoolean(12), rs.getBoolean(13), rs.getBoolean(14), rs.getBoolean(15))).single();
  }

  /** True when a password alone must not open a session (second factor required or password sign-in switched off). */
  public boolean needsSecondStep(long userId) {
    return jdbc.sql("""
        SELECT EXISTS (SELECT 1 FROM user_security WHERE user_id = :u AND (mfa <> 'off' OR totp_enabled OR phone IS NOT NULL OR NOT password_enabled))
            OR (SELECT force_email_mfa FROM security_policy WHERE id = 1)""")
        .param("u", userId).query(Boolean.class).single();
  }

  /** A passkey sign-in that began without knowing the account learns it once the passkey has been verified. */
  public void bindFlowUser(String flowId, long userId) {
    jdbc.sql("UPDATE security_flows SET user_id = :u WHERE id = :id").param("u", userId).param("id", flowId).update();
  }

  // ---- backup codes -----------------------------------------------------------------------------------------------

  public record BackupCode(long id, String hash) {}

  /** Replaces every existing code (used or not) with the new hashes, in one transaction. */
  @org.springframework.transaction.annotation.Transactional
  public void replaceBackupCodes(long userId, List<String> hashes) {
    jdbc.sql("DELETE FROM backup_codes WHERE user_id = :u").param("u", userId).update();
    for (String hash : hashes) {
      jdbc.sql("INSERT INTO backup_codes(user_id, code_hash) VALUES (:u, :h)").param("u", userId).param("h", hash).update();
    }
    jdbc.sql("UPDATE user_security SET revision = revision + 1 WHERE user_id = :u").param("u", userId).update();
  }

  public int deleteBackupCodes(long userId) {
    int removed = jdbc.sql("DELETE FROM backup_codes WHERE user_id = :u").param("u", userId).update();
    jdbc.sql("UPDATE user_security SET revision = revision + 1 WHERE user_id = :u").param("u", userId).update();
    return removed;
  }

  public List<BackupCode> unusedBackupCodes(long userId) {
    return jdbc.sql("SELECT id, code_hash FROM backup_codes WHERE user_id = :u AND used_at IS NULL ORDER BY id").param("u", userId)
        .query((rs, i) -> new BackupCode(rs.getLong(1), rs.getString(2))).list();
  }

  /** Spends one code; false when it was already spent (two requests racing with the same code cannot both win). */
  public boolean spendBackupCode(long id) {
    return jdbc.sql("UPDATE backup_codes SET used_at = now() WHERE id = :id AND used_at IS NULL").param("id", id).update() == 1;
  }

  public int backupCodesLeft(long userId) {
    return jdbc.sql("SELECT count(*) FROM backup_codes WHERE user_id = :u AND used_at IS NULL").param("u", userId).query(Integer.class).single();
  }

  /** Administrator reset: every sign-in method except the password goes, and password sign-in is on again. */
  @org.springframework.transaction.annotation.Transactional
  public void resetAll(long userId) {
    profile(userId);
    jdbc.sql("DELETE FROM passkeys WHERE user_id = :u").param("u", userId).update();
    jdbc.sql("DELETE FROM backup_codes WHERE user_id = :u").param("u", userId).update();
    jdbc.sql("UPDATE user_security SET totp_secret = NULL, totp_enabled = FALSE, totp_last_step = 0, phone = NULL, "
        + "recovery_email = NULL, mfa = 'off', password_enabled = TRUE, email_code_enabled = FALSE, revision = revision + 1 "
        + "WHERE user_id = :u").param("u", userId).update();
  }

  public void setPreferences(long userId, boolean passwordEnabled, boolean emailCodeEnabled, String mfa) {
    jdbc.sql("UPDATE user_security SET password_enabled = :p, email_code_enabled = :e, mfa = :m, revision = revision + 1 WHERE user_id = :u")
        .param("p", passwordEnabled).param("e", emailCodeEnabled).param("m", mfa).param("u", userId).update();
  }

  public void setSecondFactorSwitches(long userId, boolean password, boolean passkey, boolean email, boolean reminders) {
    jdbc.sql("""
        UPDATE user_security SET second_factor_password = :a, second_factor_passkey = :b, second_factor_email = :c,
               reminders_enabled = :r, revision = revision + 1 WHERE user_id = :u""")
        .param("a", password).param("b", passkey).param("c", email).param("r", reminders).param("u", userId).update();
  }

  public void setPhone(long userId, String phone) {
    jdbc.sql("UPDATE user_security SET phone = :p, revision = revision + 1 WHERE user_id = :u").param("p", phone).param("u", userId).update();
  }

  /** Removing the phone also ends SMS as the second factor. */
  public void clearPhone(long userId) {
    jdbc.sql("UPDATE user_security SET phone = NULL, mfa = CASE WHEN mfa = 'sms' THEN 'off' ELSE mfa END, revision = revision + 1 WHERE user_id = :u")
        .param("u", userId).update();
  }

  public void setRecoveryEmail(long userId, String email) {
    jdbc.sql("UPDATE user_security SET recovery_email = :e, revision = revision + 1 WHERE user_id = :u").param("e", email).param("u", userId).update();
  }

  public void clearRecoveryEmail(long userId) {
    jdbc.sql("UPDATE user_security SET recovery_email = NULL, revision = revision + 1 WHERE user_id = :u").param("u", userId).update();
  }

  /** Active, enabled people who have no second factor configured; the workspace rule needs this to be zero. */
  public long peopleWithoutSecondFactor() {
    return jdbc.sql("""
        SELECT count(*) FROM users u
         WHERE u.enabled AND NOT u.frozen AND u.deleted_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM user_security s WHERE s.user_id = u.id AND (s.totp_enabled OR s.phone IS NOT NULL))""").query(Long.class).single();
  }

  public long recentSends(String destinationKey, int minutes) {
    return jdbc.sql("SELECT count(*) FROM security_code_sends WHERE destination_key = :d AND sent_at > now() - make_interval(mins => :m)")
        .param("d", destinationKey).param("m", minutes).query(Long.class).single();
  }

  public long recentSends(int minutes) {
    return jdbc.sql("SELECT count(*) FROM security_code_sends WHERE sent_at > now() - make_interval(mins => :m)").param("m", minutes)
        .query(Long.class).single();
  }

  public void recordSend(String channel, String destinationKey) {
    jdbc.sql("INSERT INTO security_code_sends(channel, destination_key) VALUES (:c, :d)").param("c", channel).param("d", destinationKey).update();
  }

  public void enableTotp(long userId, byte[] encryptedSecret, long step) {
    jdbc.sql("""
        UPDATE user_security SET totp_secret = :s, totp_enabled = TRUE, totp_last_step = :t, revision = revision + 1
         WHERE user_id = :u""").param("s", encryptedSecret).param("t", step).param("u", userId).update();
  }

  /** Removes the authenticator; if it was the second factor, the account falls back to no second factor. */
  public void disableTotp(long userId) {
    jdbc.sql("""
        UPDATE user_security SET totp_secret = NULL, totp_enabled = FALSE, totp_last_step = 0,
               mfa = CASE WHEN mfa = 'totp' THEN 'off' ELSE mfa END, revision = revision + 1
         WHERE user_id = :u""").param("u", userId).update();
  }

  /** Atomically records a used time step; false when that step (or a later one) was already accepted. */
  public boolean acceptTotpStep(long userId, long step) {
    return jdbc.sql("UPDATE user_security SET totp_last_step = :s WHERE user_id = :u AND totp_last_step < :s")
        .param("s", step).param("u", userId).update() == 1;
  }

  public List<Key> keys(long userId) {
    return jdbc.sql("""
        SELECT id, user_id, credential_id, credential_data, sign_count, backup_eligible, name, storage, created_at
          FROM passkeys WHERE user_id = :u ORDER BY id""").param("u", userId).query(SecurityStore::key).list();
  }

  public Optional<Key> keyByCredential(byte[] credentialId) {
    return jdbc.sql("""
        SELECT id, user_id, credential_id, credential_data, sign_count, backup_eligible, name, storage, created_at
          FROM passkeys WHERE credential_id = :c""").param("c", credentialId).query(SecurityStore::key).optional();
  }

  private static Key key(java.sql.ResultSet rs, int i) throws java.sql.SQLException {
    return new Key(rs.getLong(1), rs.getLong(2), rs.getBytes(3), rs.getBytes(4), rs.getLong(5), rs.getBoolean(6),
        rs.getString(7), rs.getString(8), rs.getObject(9, OffsetDateTime.class));
  }

  public void addKey(long userId, Passkeys.Registered key, String name, String storage) {
    jdbc.sql("""
        INSERT INTO passkeys(user_id, credential_id, credential_data, sign_count, backup_eligible, name, storage)
        VALUES (:u, :c, :d, :n, :b, :name, :s)""").param("u", userId).param("c", key.credentialId())
        .param("d", key.credentialData()).param("n", key.signCount()).param("b", key.backupEligible())
        .param("name", name).param("s", storage).update();
    jdbc.sql("UPDATE user_security SET revision = revision + 1 WHERE user_id = :u").param("u", userId).update();
  }

  /** Deletes one of the user's own keys; a second factor that relied on passkeys falls back when none remain. */
  public boolean deleteKey(long userId, long keyId) {
    boolean removed = jdbc.sql("DELETE FROM passkeys WHERE id = :id AND user_id = :u").param("id", keyId)
        .param("u", userId).update() == 1;
    if (removed) {
      jdbc.sql("""
          UPDATE user_security SET revision = revision + 1,
                 mfa = CASE WHEN mfa = 'passkey' AND NOT EXISTS (SELECT 1 FROM passkeys WHERE user_id = :u) THEN 'off' ELSE mfa END
           WHERE user_id = :u""").param("u", userId).update();
    }
    return removed;
  }

  public void setSignCount(long keyId, long count) {
    jdbc.sql("UPDATE passkeys SET sign_count = :c WHERE id = :id").param("c", count).param("id", keyId).update();
  }

  public Policy policy() {
    return jdbc.sql("SELECT revision, allow_synced, allow_hardware, force_email_mfa FROM security_policy WHERE id = 1")
        .query((rs, i) -> new Policy(rs.getLong(1), rs.getBoolean(2), rs.getBoolean(3), rs.getBoolean(4))).single();
  }

  public void setPolicy(boolean allowSynced, boolean allowHardware, boolean forceEmailMfa) {
    jdbc.sql("UPDATE security_policy SET allow_synced = :s, allow_hardware = :h, force_email_mfa = :f, revision = revision + 1 WHERE id = 1")
        .param("s", allowSynced).param("h", allowHardware).param("f", forceEmailMfa).update();
  }

  public void createFlow(String id, Long userId, String email, String action, String stage, String command,
      byte[] challenge, byte[] secret, int minutes) {
    jdbc.sql("""
        INSERT INTO security_flows(id, user_id, email, action, stage, command, challenge, secret, expires_at)
        VALUES (:id, :u, :e, :a, :st, :c, :ch, :s, now() + make_interval(mins => :m))""")
        .param("id", id).param("u", userId).param("e", email).param("a", action).param("st", stage).param("c", command)
        .param("ch", challenge).param("s", secret).param("m", minutes).update();
  }

  public Optional<Flow> flow(String id) {
    return jdbc.sql("""
        SELECT id, user_id, email, action, stage, command, challenge, secret, attempts
          FROM security_flows WHERE id = :id AND expires_at > now()""").param("id", id)
        .query((rs, i) -> new Flow(rs.getString(1), (Long) rs.getObject(2), rs.getString(3), rs.getString(4),
            rs.getString(5), rs.getString(6), rs.getBytes(7), rs.getBytes(8), rs.getInt(9))).optional();
  }

  public OffsetDateTime flowExpiry(String id) {
    return jdbc.sql("SELECT expires_at FROM security_flows WHERE id = :id").param("id", id)
        .query((rs, i) -> rs.getObject(1, OffsetDateTime.class)).single();
  }

  public void moveFlow(String id, String stage, byte[] challenge, byte[] secret) {
    jdbc.sql("UPDATE security_flows SET stage = :st, challenge = :ch, secret = :s WHERE id = :id")
        .param("st", stage).param("ch", challenge).param("s", secret).param("id", id).update();
  }

  /** Counts one wrong proof and returns the total for this flow. */
  public int failFlow(String id) {
    return jdbc.sql("UPDATE security_flows SET attempts = attempts + 1 WHERE id = :id RETURNING attempts")
        .param("id", id).query(Integer.class).optional().orElse(Integer.MAX_VALUE);
  }

  public void deleteFlow(String id) {
    jdbc.sql("DELETE FROM security_flows WHERE id = :id").param("id", id).update();
  }

  @Scheduled(initialDelay = 60_000, fixedDelay = 600_000)
  public void purgeExpiredFlows() {
    jdbc.sql("DELETE FROM security_code_sends WHERE sent_at < now() - interval '1 day'").update();
    jdbc.sql("DELETE FROM security_flows WHERE expires_at < now() - interval '1 hour'").update();
  }
}
