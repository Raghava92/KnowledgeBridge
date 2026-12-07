package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.knowledgebridge.gbrain.GbrainIndex;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Passwords are hashed with Argon2id, older bcrypt hashes upgrade at sign-in, and every response carries the CSP. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PasswordUpgradeIT {
  private static final String JSON = "application/json";
  /** Made fresh for every run, so no password is written in the source. */
  private static final String SECRET = UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @MockitoBean GbrainIndex index;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
  }

  private String hashOf(String email) {
    return jdbc.sql("SELECT password_hash FROM users WHERE username = :u").param("u", email).query(String.class).single();
  }

  @Test
  void newHashesAreArgon2idAndBcryptHashesUpgradeAtSignIn() throws Exception {
    assertThat(encoder.encode(SECRET)).startsWith("{argon2id}");
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('old@test.local', 'Old', :p, 'USER')")
        .param("p", new BCryptPasswordEncoder().encode(SECRET)).update();
    assertThat(hashOf("old@test.local")).startsWith("$2");
    mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"old@test.local\",\"password\":\"" + SECRET + "\"}")).andExpect(status().isOk());
    String upgraded = hashOf("old@test.local");
    assertThat(upgraded).startsWith("{argon2id}");
    assertThat(encoder.matches(SECRET, upgraded)).isTrue();
    mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"old@test.local\",\"password\":\"" + SECRET + "\"}")).andExpect(status().isOk());
  }

  @Test
  void everyResponseCarriesTheContentSecurityPolicy() throws Exception {
    mvc.perform(get("/api/session")).andExpect(header().string("Content-Security-Policy",
        org.hamcrest.Matchers.allOf(org.hamcrest.Matchers.containsString("default-src 'self'"),
            org.hamcrest.Matchers.containsString("frame-ancestors 'none'"), org.hamcrest.Matchers.containsString("object-src 'none'"))));
  }
}
