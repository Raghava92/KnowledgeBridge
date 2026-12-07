package com.knowledgebridge.auth;

import java.security.SecureRandom;
import java.util.Base64;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Development profile only: one administrator and one member to try the app with. Their passwords come from
 * {@code KB_SEED_ADMIN_PASSWORD} and {@code KB_SEED_USER_PASSWORD}, never from SQL. With one-click demo sign-in on
 * ({@code KB_DEMO_LOGIN}) and no password given, each account gets a random password nobody knows, and the sign-in page's
 * demo buttons are the way in.
 */
@Component
@Profile("dev")
public class DevSeed implements ApplicationRunner {
  private static final Logger log = LoggerFactory.getLogger(DevSeed.class);
  private static final SecureRandom RANDOM = new SecureRandom();

  private final JdbcClient jdbc;
  private final UserRepository users;
  private final PasswordEncoder encoder;
  private final String adminPassword;
  private final String userPassword;
  private final boolean demo;

  public DevSeed(JdbcClient jdbc, UserRepository users, PasswordEncoder encoder,
      @Value("${kb.seed.admin-password:}") String adminPassword,
      @Value("${kb.seed.user-password:}") String userPassword, @Value("${kb.demo-login:false}") boolean demo) {
    this.jdbc = jdbc;
    this.users = users;
    this.encoder = encoder;
    this.adminPassword = adminPassword;
    this.userPassword = userPassword;
    this.demo = demo;
  }

  @Override
  public void run(ApplicationArguments args) {
    seed(StartController.DEMO_ADMIN, "Demo administrator", "ADMIN", adminPassword);
    seed(StartController.DEMO_USER, "Demo user", "USER", userPassword);
  }

  private void seed(String email, String name, String role, String password) {
    if (users.exists(email)) return;
    String chosen = password;
    if (chosen.isBlank()) {
      if (!demo) {
        log.warn("Seed password for {} is not set; account not created", email);
        return;
      }
      byte[] random = new byte[24];
      RANDOM.nextBytes(random);
      chosen = Base64.getUrlEncoder().withoutPadding().encodeToString(random);
    }
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u, :n, :p, :r)")
        .param("u", email).param("n", name).param("p", encoder.encode(chosen)).param("r", role).update();
    log.info("Seeded development account {}", email);
  }
}
