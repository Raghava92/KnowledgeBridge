package com.knowledgebridge;

import org.springframework.jdbc.core.simple.JdbcClient;

/** Resets the dedicated test database in dependency order so suites never depend on each other's leftovers. */
public final class TestDb {
  private TestDb() {}

  public static void clean(JdbcClient jdbc) {
    for (String table : new String[] {"webhooks", "job_locks", "group_budgets", "bridge_deliveries", "bridge_link_codes", "bridge_links", "bridge_settings", "mcp_approvals", "mcp_servers", "rest_connectors", "api_tokens", "duplicate_ignores", "notifications", "reminders", "library_items", "answer_cache", "security_code_sends", "eval_runs", "eval_questions", "appearance", "plugin_profiles", "integration_run_failures", "integration_runs", "integration_oauth_states", "integration_connections", "integrations", "audit_log", "usage_events", "source_reviews",
        "knowledge_requests", "document_files", "documents", "knowledge_folders", "group_members", "models", "integrations", "login_attempts", "chat_reports", "security_flows", "access_revoked", "chats"}) {
      jdbc.sql("DELETE FROM " + table).update();
    }
    jdbc.sql("UPDATE security_policy SET allow_synced = TRUE, allow_hardware = TRUE, force_email_mfa = FALSE, revision = 1 WHERE id = 1").update();
    // Groups created by tests use the "tg-" prefix; kb-all and kb-eng are permanent.
    jdbc.sql("DELETE FROM group_tokens WHERE group_id LIKE 'tg-%'").update();
    jdbc.sql("DELETE FROM access_groups WHERE id LIKE 'tg-%'").update();
    jdbc.sql("DELETE FROM app_settings WHERE key IN ('default_model_policy', 'cache_enabled', 'cache_ttl_hours', 'access_trash_retention_days', 'step_up_required', 'access_domains', 'access_open_sign_up', 'audit_signing_key')").update();
    jdbc.sql("UPDATE app_settings SET value = '30' WHERE key = 'trash_retention_days'").update();
    jdbc.sql("DELETE FROM users WHERE username LIKE '%@test.local' OR username LIKE '%@eval.local' OR username LIKE '%@example.org'").update();
  }
}
