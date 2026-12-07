package com.knowledgebridge.ops;

import java.util.ArrayList;
import java.util.List;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/**
 * Refuses to start in the prod profile with an unsafe or incomplete configuration. The message lists setting names only,
 * never values.
 */
@Component
@Profile("prod")
public class ProductionGuard implements ApplicationRunner {
  private final Environment env;

  public ProductionGuard(Environment env) {
    this.env = env;
  }

  @Override
  public void run(ApplicationArguments args) {
    List<String> problems = problems(env);
    if (!problems.isEmpty()) {
      throw new IllegalStateException("Unsafe production configuration: " + String.join("; ", problems));
    }
  }

  static List<String> problems(Environment env) {
    List<String> problems = new ArrayList<>();
    for (String required : List.of("DB_URL", "DB_USER", "DB_PASSWORD", "KB_SECRET_KEY", "GBRAIN_URL", "GBRAIN_TOKEN")) {
      if (blank(env.getProperty(required))) problems.add(required + " is not set");
    }
    if (!"true".equalsIgnoreCase(env.getProperty("KB_COOKIE_SECURE", "false"))) problems.add("KB_COOKIE_SECURE must be true (sessions travel over https)");
    String publicUrl = env.getProperty("KB_PUBLIC_URL", "");
    if (!publicUrl.startsWith("https://")) problems.add("KB_PUBLIC_URL must be the https address people use");
    if ("true".equalsIgnoreCase(env.getProperty("kb.seed.enabled", "false"))) problems.add("kb.seed.enabled must be false");
    if ("true".equalsIgnoreCase(env.getProperty("kb.demo-login", "false"))) {
      problems.add("kb.demo-login must be false (one-click demo sign-in)");
    }
    if ("true".equalsIgnoreCase(env.getProperty("kb.delivery.dev-log", "false"))) problems.add("kb.delivery.dev-log must be false (codes would be written to the log instead of sent)");
    if ("false".equalsIgnoreCase(env.getProperty("kb.security.step-up", "true"))) problems.add("kb.security.step-up must not be false (sensitive admin actions would not ask for the password)");
    if ("true".equalsIgnoreCase(env.getProperty("kb.egress.allow-loopback", "false"))) problems.add("kb.egress.allow-loopback must be false (plugin requests could reach this machine)");
    problems.addAll(secretsInFiles(env));
    return problems;
  }

  /** The values that must never sit in a file in production; they come from the service's environment. */
  static final List<String> SECRET_KEYS = List.of("DB_PASSWORD", "KB_SECRET_KEY", "GBRAIN_TOKEN");

  /**
   * A secret that is set, but not as an operating-system environment variable, was read from a file such as local.properties.
   * Only checked where the environment has the operating-system source (a real start, not a bare unit-test environment).
   */
  static List<String> secretsInFiles(Environment env) {
    String source = org.springframework.core.env.StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME;
    if (!(env instanceof org.springframework.core.env.ConfigurableEnvironment configurable)
        || !configurable.getPropertySources().contains(source)) {
      return List.of();
    }
    org.springframework.core.env.PropertySource<?> system = configurable.getPropertySources().get(source);
    return SECRET_KEYS.stream().filter(key -> !blank(env.getProperty(key)) && system != null && !system.containsProperty(key))
        .map(key -> key + " must be an environment variable of the service, not a value in a file").toList();
  }

  private static boolean blank(String value) {
    return value == null || value.isBlank();
  }
}
