package com.knowledgebridge.auth;

import com.knowledgebridge.web.AppSettings;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Whether administrators are asked for their password again before sensitive actions (deleting for good, changing models,
 * people or data policy). Until an administrator chooses in Settings › Security, {@code kb.security.step-up-default}
 * decides (off unless KB_STEP_UP_DEFAULT=true, so a new installation is not interrupted during set-up); switching it off
 * later is itself a sensitive action, so the password is asked one last time, and every change is audited. Read on each sensitive request
 * only, so a change applies at once.
 */
@Component
public class StepUpSettings {
  static final String KEY = "step_up_required";

  private final JdbcClient jdbc;
  private final boolean byDefault;

  /** {@code byDefault} applies until an administrator stores a choice. */
  public StepUpSettings(JdbcClient jdbc, @Value("${kb.security.step-up-default:false}") boolean byDefault) {
    this.jdbc = jdbc;
    this.byDefault = byDefault;
  }

  /** The administrator's stored choice, or the installation default when none was made. */
  public boolean required() {
    return AppSettings.flag(jdbc, KEY, byDefault);
  }

  /** Stores the choice. */
  public void set(boolean required) {
    AppSettings.put(jdbc, KEY, Boolean.toString(required));
  }
}
