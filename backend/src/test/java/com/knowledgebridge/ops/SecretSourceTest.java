package com.knowledgebridge.ops;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.mock.env.MockEnvironment;

/** In production a secret must come from the service's environment, not from a properties file. */
class SecretSourceTest {
  private static StandardEnvironment environment(Map<String, Object> osEnvironment, Map<String, Object> file) {
    StandardEnvironment env = new StandardEnvironment();
    env.getPropertySources().replace(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME,
        new MapPropertySource(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME, osEnvironment));
    env.getPropertySources().addLast(new MapPropertySource("Config resource 'file [config/local.properties]'", file));
    return env;
  }

  @Test
  void aSecretReadFromAFileIsReportedByName() {
    var env = environment(Map.of("DB_USER", "kb"), Map.of("DB_PASSWORD", "marker-one", "KB_SECRET_KEY", "marker-two", "DB_USER", "kb"));
    assertThat(ProductionGuard.secretsInFiles(env)).hasSize(2)
        .anyMatch(problem -> problem.startsWith("DB_PASSWORD must be an environment variable"))
        .anyMatch(problem -> problem.startsWith("KB_SECRET_KEY must be an environment variable"))
        .noneMatch(problem -> problem.contains("marker"));
  }

  @Test
  void aSecretSetInTheEnvironmentPassesEvenIfAFileAlsoHasIt() {
    var env = environment(Map.of("DB_PASSWORD", "a", "KB_SECRET_KEY", "b", "GBRAIN_TOKEN", "c"), Map.of("DB_PASSWORD", "old"));
    assertThat(ProductionGuard.secretsInFiles(env)).isEmpty();
  }

  @Test
  void aSecretThatIsNotSetAtAllIsLeftToTheRequiredCheck() {
    assertThat(ProductionGuard.secretsInFiles(environment(Map.of(), Map.of()))).isEmpty();
  }

  @Test
  void aBareTestEnvironmentWithoutTheOperatingSystemSourceIsNotChecked() {
    assertThat(ProductionGuard.secretsInFiles(new MockEnvironment().withProperty("DB_PASSWORD", "x"))).isEmpty();
  }
}
