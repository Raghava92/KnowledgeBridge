package com.knowledgebridge.models;

import com.knowledgebridge.web.AppSettings;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class ModelRepository {
  /** Never carries the encrypted key; {@code hasKey} is the only trace of it outside {@link #keyBlob}. */
  public record Row(UUID id, String name, String provider, String purpose, String hosting, String protocol,
      String endpoint, String deploymentRef, String adapterId, String authentication, String providerModel,
      boolean enabled, boolean availableToUsers, double temperature, int maxOutputTokens, Integer contextWindow,
      Double topP, Integer timeoutSeconds, Boolean streaming, Boolean structuredOutput, String pricingJson,
      String status, boolean hasKey, int position) {}

  private static final String COLUMNS = """
      id, name, provider, purpose, hosting, protocol, endpoint, deployment_ref, adapter_id, authentication,
      provider_model, enabled, available_to_users, temperature, max_output_tokens, context_window, top_p,
      timeout_seconds, streaming, structured_output, pricing::text AS pricing, status,
      (api_key_enc IS NOT NULL) AS has_key, position""";

  private final JdbcClient jdbc;

  public ModelRepository(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  private static Integer integer(ResultSet rs, String column) throws SQLException {
    int value = rs.getInt(column);
    return rs.wasNull() ? null : value;
  }

  private static Double decimal(ResultSet rs, String column) throws SQLException {
    double value = rs.getDouble(column);
    return rs.wasNull() ? null : value;
  }

  private static Boolean bool(ResultSet rs, String column) throws SQLException {
    boolean value = rs.getBoolean(column);
    return rs.wasNull() ? null : value;
  }

  private static Row map(ResultSet rs, int i) throws SQLException {
    return new Row(rs.getObject("id", UUID.class), rs.getString("name"), rs.getString("provider"),
        rs.getString("purpose"), rs.getString("hosting"), rs.getString("protocol"), rs.getString("endpoint"),
        rs.getString("deployment_ref"), rs.getString("adapter_id"), rs.getString("authentication"),
        rs.getString("provider_model"), rs.getBoolean("enabled"), rs.getBoolean("available_to_users"),
        rs.getDouble("temperature"), rs.getInt("max_output_tokens"), integer(rs, "context_window"),
        decimal(rs, "top_p"), integer(rs, "timeout_seconds"), bool(rs, "streaming"), bool(rs, "structured_output"),
        rs.getString("pricing"), rs.getString("status"), rs.getBoolean("has_key"), rs.getInt("position"));
  }

  public List<Row> list() {
    return jdbc.sql("SELECT " + COLUMNS + " FROM models WHERE deleted_at IS NULL ORDER BY position, created_at").query(ModelRepository::map).list();
  }

  public Optional<Row> find(UUID id) {
    return jdbc.sql("SELECT " + COLUMNS + " FROM models WHERE id = :id AND deleted_at IS NULL").param("id", id).query(ModelRepository::map).optional();
  }

  public long count() {
    return jdbc.sql("SELECT count(*) FROM models WHERE deleted_at IS NULL").query(Long.class).single();
  }

  public Optional<byte[]> keyBlob(UUID id) {
    return jdbc.sql("SELECT api_key_enc FROM models WHERE id = :id AND api_key_enc IS NOT NULL").param("id", id)
        .query((rs, i) -> rs.getBytes(1)).optional();
  }

  public void insert(Row r, byte[] encryptedKey) {
    jdbc.sql("""
        INSERT INTO models(id, name, provider, purpose, hosting, protocol, endpoint, deployment_ref, adapter_id,
          authentication, provider_model, enabled, available_to_users, temperature, max_output_tokens, context_window,
          top_p, timeout_seconds, streaming, structured_output, pricing, status, api_key_enc, position)
        VALUES (:id, :name, :provider, :purpose, :hosting, :protocol, :endpoint, :dref, :adapter, :auth, :pm, :enabled,
          :users, :temp, :maxOut, :ctx, :topP, :timeout, :streaming, :structured, CAST(:pricing AS jsonb), :status,
          :key, (SELECT COALESCE(max(position), 0) + 1 FROM models))""")
        .params(params(r)).param("key", encryptedKey).update();
  }

  /** Updates configuration; the stored key is replaced only when a new ciphertext is supplied. */
  public void update(Row r, byte[] newEncryptedKey) {
    jdbc.sql("""
        UPDATE models SET name=:name, provider=:provider, purpose=:purpose, hosting=:hosting, protocol=:protocol,
          endpoint=:endpoint, deployment_ref=:dref, adapter_id=:adapter, authentication=:auth, provider_model=:pm,
          enabled=:enabled, available_to_users=:users, temperature=:temp, max_output_tokens=:maxOut,
          context_window=:ctx, top_p=:topP, timeout_seconds=:timeout, streaming=:streaming,
          structured_output=:structured, pricing=CAST(:pricing AS jsonb), status=:status,
          api_key_enc = COALESCE(:key, api_key_enc), updated_at = now() WHERE id = :id""")
        .params(params(r)).param("key", newEncryptedKey).update();
  }

  /** Drops a stored key (authentication switched to none). */
  public void clearKey(UUID id) {
    jdbc.sql("UPDATE models SET api_key_enc = NULL WHERE id = :id").param("id", id).update();
  }

  private static java.util.Map<String, Object> params(Row r) {
    java.util.Map<String, Object> p = new java.util.HashMap<>();
    p.put("id", r.id());
    p.put("name", r.name());
    p.put("provider", r.provider());
    p.put("purpose", r.purpose());
    p.put("hosting", r.hosting());
    p.put("protocol", r.protocol());
    p.put("endpoint", r.endpoint());
    p.put("dref", r.deploymentRef());
    p.put("adapter", r.adapterId());
    p.put("auth", r.authentication());
    p.put("pm", r.providerModel());
    p.put("enabled", r.enabled());
    p.put("users", r.availableToUsers());
    p.put("temp", r.temperature());
    p.put("maxOut", r.maxOutputTokens());
    p.put("ctx", r.contextWindow());
    p.put("topP", r.topP());
    p.put("timeout", r.timeoutSeconds());
    p.put("streaming", r.streaming());
    p.put("structured", r.structuredOutput());
    p.put("pricing", r.pricingJson());
    p.put("status", r.status());
    return p;
  }

  public void setEnabled(UUID id, boolean enabled) {
    jdbc.sql("UPDATE models SET enabled = :e, updated_at = now() WHERE id = :id").param("e", enabled).param("id", id).update();
  }

  public void setStatus(UUID id, String status) {
    jdbc.sql("UPDATE models SET status = :s, updated_at = now() WHERE id = :id").param("s", status).param("id", id).update();
  }

  public record Trashed(UUID id, String name, String providerModel, String hosting, java.time.Instant deletedAt) {}

  public List<Trashed> trashed() {
    return jdbc.sql("SELECT id, name, provider_model, hosting, deleted_at FROM models WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC")
        .query((rs, i) -> new Trashed(rs.getObject("id", UUID.class), rs.getString("name"), rs.getString("provider_model"),
            rs.getString("hosting"), rs.getTimestamp("deleted_at").toInstant())).list();
  }

  public boolean trash(UUID id) {
    return jdbc.sql("UPDATE models SET deleted_at = now(), enabled = FALSE, updated_at = now() WHERE id = :id AND deleted_at IS NULL")
        .param("id", id).update() > 0;
  }

  public boolean restore(UUID id) {
    return jdbc.sql("UPDATE models SET deleted_at = NULL, enabled = FALSE, position = (SELECT COALESCE(max(position), 0) + 1 FROM models), updated_at = now() WHERE id = :id AND deleted_at IS NOT NULL")
        .param("id", id).update() > 0;
  }

  /** Permanent deletion; only a model already in Trash can be purged. */
  public boolean purge(UUID id) {
    return jdbc.sql("DELETE FROM models WHERE id = :id AND deleted_at IS NOT NULL").param("id", id).update() > 0;
  }

  public void setPositions(List<UUID> ids) {
    for (int i = 0; i < ids.size(); i++) {
      jdbc.sql("UPDATE models SET position = :p WHERE id = :id AND deleted_at IS NULL").param("p", i + 1).param("id", ids.get(i)).update();
    }
  }

  public void delete(UUID id) {
    jdbc.sql("DELETE FROM models WHERE id = :id").param("id", id).update();
  }

  public Optional<String> setting(String key) {
    return AppSettings.get(jdbc, key);
  }

  public void putSetting(String key, String value) {
    AppSettings.put(jdbc, key, value);
  }

  public void deleteSetting(String key) {
    AppSettings.remove(jdbc, key);
  }
}
