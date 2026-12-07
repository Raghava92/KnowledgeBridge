package com.knowledgebridge.web;

import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;

/**
 * The one place that reads and writes the {@code app_settings} key-value table, so every feature stores its workspace
 * settings the same way: a text value per key, an upsert on write.
 */
public final class AppSettings {
  private AppSettings() {}

  /** The stored value of {@code key}, if any. */
  public static Optional<String> get(JdbcClient jdbc, String key) {
    return jdbc.sql("SELECT value FROM app_settings WHERE key = :k").param("k", key).query(String.class).optional();
  }

  /** A switch stored as text: anything but "false" is on; a missing key is {@code fallback}. */
  public static boolean flag(JdbcClient jdbc, String key, boolean fallback) {
    return get(jdbc, key).map(value -> !"false".equals(value)).orElse(fallback);
  }

  /** Stores {@code value} under {@code key}, replacing any earlier value. */
  public static void put(JdbcClient jdbc, String key, String value) {
    jdbc.sql("INSERT INTO app_settings(key, value) VALUES (:k, :v) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value")
        .param("k", key).param("v", value).update();
  }

  /** Removes {@code key}; a missing key is not an error. */
  public static void remove(JdbcClient jdbc, String key) {
    jdbc.sql("DELETE FROM app_settings WHERE key = :k").param("k", key).update();
  }
}
