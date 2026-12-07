package com.knowledgebridge.access;

import com.knowledgebridge.web.AppSettings;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * How long people and groups stay in the People and access Trash. This is its own setting: Knowledge Trash keeps its
 * own period, and changing one never changes the other.
 */
@Component
public class AccessTrashSettings {
  static final String KEY = "access_trash_retention_days";
  static final int DEFAULT_DAYS = 30;

  private final JdbcClient jdbc;

  public AccessTrashSettings(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  public int days() {
    return AppSettings.get(jdbc, KEY)
        .map(value -> {
          try {
            int days = Integer.parseInt(value);
            return days >= 1 && days <= 365 ? days : DEFAULT_DAYS;
          } catch (NumberFormatException e) {
            return DEFAULT_DAYS;
          }
        }).orElse(DEFAULT_DAYS);
  }

  public int set(int days) {
    if (days < 1 || days > 365) throw new Rejected("retention-days");
    AppSettings.put(jdbc, KEY, Integer.toString(days));
    return days;
  }
}
