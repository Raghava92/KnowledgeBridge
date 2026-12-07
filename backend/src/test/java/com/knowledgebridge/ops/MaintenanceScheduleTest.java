package com.knowledgebridge.ops;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

/** An empty setting (an empty line in local.properties) must switch a job off, not stop the server from starting. */
class MaintenanceScheduleTest {
  @Test
  void emptyAndDashMeanOff() {
    assertThat(MaintenanceSchedule.cron("KB_REINDEX_CRON", "")).isEqualTo("-");
    assertThat(MaintenanceSchedule.cron("KB_REINDEX_CRON", "  ")).isEqualTo("-");
    assertThat(MaintenanceSchedule.cron("KB_REINDEX_CRON", null)).isEqualTo("-");
    assertThat(MaintenanceSchedule.cron("KB_REINDEX_CRON", "-")).isEqualTo("-");
  }

  @Test
  void aValidExpressionIsKeptAndAnInvalidOneNamesTheSetting() {
    assertThat(MaintenanceSchedule.cron("KB_REINDEX_CRON", " 0 0 3 * * SUN ")).isEqualTo("0 0 3 * * SUN");
    assertThatThrownBy(() -> MaintenanceSchedule.cron("KB_DUPLICATES_CRON", "every night"))
        .isInstanceOf(IllegalStateException.class).hasMessageContaining("KB_DUPLICATES_CRON");
  }
}
