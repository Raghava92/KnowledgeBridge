package com.knowledgebridge.ops;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

class ProductionGuardTest {
  private static MockEnvironment complete() {
    return new MockEnvironment().withProperty("DB_URL", "jdbc:postgresql://127.0.0.1/kb").withProperty("DB_USER", "kb")
        .withProperty("DB_PASSWORD", "p").withProperty("KB_SECRET_KEY", "k").withProperty("GBRAIN_URL", "http://127.0.0.1:3131/mcp")
        .withProperty("GBRAIN_TOKEN", "t").withProperty("KB_COOKIE_SECURE", "true").withProperty("KB_PUBLIC_URL", "https://kb.example.com");
  }

  @Test
  void aCompleteConfigurationPasses() {
    assertThat(ProductionGuard.problems(complete())).isEmpty();
  }

  @Test
  void missingSecretsAndInsecureSettingsAreNamedWithoutRevealingValues() {
    MockEnvironment env = new MockEnvironment().withProperty("KB_COOKIE_SECURE", "false").withProperty("KB_PUBLIC_URL", "http://localhost:5173")
        .withProperty("kb.seed.enabled", "true").withProperty("DB_PASSWORD", "super-secret-value");
    var problems = ProductionGuard.problems(env);
    assertThat(problems).anyMatch(p -> p.startsWith("KB_SECRET_KEY")).anyMatch(p -> p.startsWith("DB_URL")).anyMatch(p -> p.startsWith("GBRAIN_TOKEN"))
        .anyMatch(p -> p.contains("KB_COOKIE_SECURE")).anyMatch(p -> p.contains("KB_PUBLIC_URL")).anyMatch(p -> p.contains("kb.seed.enabled"));
    assertThat(String.join(" ", problems)).doesNotContain("super-secret-value");
  }

  @Test
  void oneClickDemoSignInIsRefused() {
    assertThat(ProductionGuard.problems(complete().withProperty("kb.demo-login", "true"))).anyMatch(problem -> problem.contains("kb.demo-login"));
  }

  @Test
  void blankValuesCountAsMissing() {
    assertThat(ProductionGuard.problems(complete().withProperty("KB_SECRET_KEY", "  "))).containsExactly("KB_SECRET_KEY is not set");
  }
}
