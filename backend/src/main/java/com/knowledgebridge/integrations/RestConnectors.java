package com.knowledgebridge.integrations;

import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.secret.SecretCipher;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * REST/JSON connectors described by data instead of code: a list URL, where the items sit in the JSON (a JSON Pointer),
 * which fields hold id, title, text and version, an optional pointer to the next page URL, and an API key sent in a chosen
 * header. Each connector's name is a source of the {@code rest} plugin, so it syncs through the shared engine. The key is
 * stored encrypted and never returned.
 */
@Service
public class RestConnectors {
  /** A connector as stored, without its secret. */
  public record Config(String name, String listUrl, String itemsPointer, String idField, String titleField, String textField,
      String versionField, String nextPointer, String authHeader, boolean hasSecret) {}

  static final String NAME = "^[a-z0-9][a-z0-9-]{1,39}$";
  static final String FIELD = "^(/[A-Za-z0-9_.~-]*)*$|^[A-Za-z0-9_.-]{1,80}$";
  static final String HEADER = "^[A-Za-z0-9-]{1,60}$";

  private final JdbcClient jdbc;
  private final SecretCipher cipher;
  private final AuditService audit;

  /** Plain wiring. */
  public RestConnectors(JdbcClient jdbc, SecretCipher cipher, AuditService audit) {
    this.jdbc = jdbc;
    this.cipher = cipher;
    this.audit = audit;
  }

  private static final String COLUMNS = """
      name, list_url, items_pointer, id_field, title_field, text_field, version_field, next_pointer, auth_header, auth_secret IS NOT NULL""";

  private static Config map(java.sql.ResultSet rs) throws java.sql.SQLException {
    return new Config(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
        rs.getString(7), rs.getString(8), rs.getString(9), rs.getBoolean(10));
  }

  /** All connectors, by name. */
  public List<Config> list() {
    return jdbc.sql("SELECT " + COLUMNS + " FROM rest_connectors ORDER BY name").query((rs, i) -> map(rs)).list();
  }

  /** One connector by name. */
  public Optional<Config> find(String name) {
    return jdbc.sql("SELECT " + COLUMNS + " FROM rest_connectors WHERE name = :n").param("n", name).query((rs, i) -> map(rs)).optional();
  }

  /** The decrypted API key, used only inside a sync call. */
  Optional<String> secret(String name) {
    return jdbc.sql("SELECT auth_secret FROM rest_connectors WHERE name = :n AND auth_secret IS NOT NULL").param("n", name)
        .query((rs, i) -> rs.getBytes(1)).optional().map(bytes -> cipher.decrypt(bytes, "rest-" + name));
  }

  /**
   * Adds or replaces a connector. Rejects a bad name, a URL EndpointGuard refuses (private hosts, plain HTTP), and field or
   * header names outside a safe character set. {@code secret} null keeps the stored key, "" removes it.
   */
  public Config save(KbPrincipal admin, Config input, String secret) {
    if (input.name() == null || !input.name().matches(NAME)) throw new IllegalArgumentException("name");
    try {
      com.knowledgebridge.ai.EndpointGuard.checkUrl(java.net.URI.create(input.listUrl()));
    } catch (RuntimeException e) {
      throw new IllegalArgumentException("url");
    }
    for (String field : List.of(nz(input.idField(), "id"), nz(input.titleField(), "title"), nz(input.textField(), "body"),
        nz(input.versionField(), "updated_at"), nz(input.itemsPointer(), ""), nz(input.nextPointer(), ""))) {
      if (!field.isEmpty() && !field.matches(FIELD)) throw new IllegalArgumentException("field");
    }
    String header = nz(input.authHeader(), "Authorization");
    if (!header.matches(HEADER)) throw new IllegalArgumentException("header");
    jdbc.sql("""
        INSERT INTO rest_connectors(name, list_url, items_pointer, id_field, title_field, text_field, version_field, next_pointer, auth_header)
        VALUES (:n, :u, :ip, :id, :t, :x, :v, :np, :h)
        ON CONFLICT (name) DO UPDATE SET list_url = EXCLUDED.list_url, items_pointer = EXCLUDED.items_pointer,
               id_field = EXCLUDED.id_field, title_field = EXCLUDED.title_field, text_field = EXCLUDED.text_field,
               version_field = EXCLUDED.version_field, next_pointer = EXCLUDED.next_pointer, auth_header = EXCLUDED.auth_header""")
        .param("n", input.name()).param("u", input.listUrl()).param("ip", nz(input.itemsPointer(), "")).param("id", nz(input.idField(), "id"))
        .param("t", nz(input.titleField(), "title")).param("x", nz(input.textField(), "body"))
        .param("v", nz(input.versionField(), "updated_at")).param("np", nz(input.nextPointer(), "")).param("h", header).update();
    if (secret != null) {
      if (secret.isBlank()) {
        jdbc.sql("UPDATE rest_connectors SET auth_secret = NULL WHERE name = :n").param("n", input.name()).update();
      } else {
        if (!cipher.available()) throw new Rejected("secret-key-missing");
        jdbc.sql("UPDATE rest_connectors SET auth_secret = :s WHERE name = :n")
            .param("s", cipher.encrypt(secret.strip(), "rest-" + input.name())).param("n", input.name()).update();
      }
    }
    audit.record(admin.id(), "rest.connector.save", input.name(), input.listUrl());
    return find(input.name()).orElseThrow();
  }

  /** Removes a connector; items it synced are removed by the next sync of the rest plugin. */
  public void remove(KbPrincipal admin, String name) {
    if (jdbc.sql("DELETE FROM rest_connectors WHERE name = :n").param("n", name).update() > 0) {
      audit.record(admin.id(), "rest.connector.remove", name, null);
    }
  }

  private static String nz(String value, String fallback) {
    return value == null || value.isBlank() ? fallback : value.strip();
  }
}
