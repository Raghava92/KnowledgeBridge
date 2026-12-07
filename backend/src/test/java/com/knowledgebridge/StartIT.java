package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.knowledgebridge.gbrain.GbrainIndex;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** A fresh installation: the first administrator is created once, demo sign-in stays closed outside development. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class StartIT {
  private static final String JSON = "application/json";
  /** Made fresh for every run, so no password is written in the source. */
  private static final String SECRET = "Kb-" + UUID.randomUUID();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @MockitoBean GbrainIndex index;

  @BeforeEach
  void fresh() {
    TestDb.clean(jdbc);
    jdbc.sql("DELETE FROM users").update();
  }

  private String firstAdmin(String email) {
    return "{\"email\":\"" + email + "\",\"name\":\"Owner\",\"password\":\"" + SECRET + "\"}";
  }

  @Test
  void theFirstAdministratorIsCreatedOnceThenTheOfferIsGone() throws Exception {
    mvc.perform(get("/api/setup")).andExpect(status().isOk()).andExpect(jsonPath("$.firstAdmin").value(true))
        .andExpect(jsonPath("$.demo.length()").value(0));
    mvc.perform(post("/api/setup/first-admin").with(csrf()).contentType(JSON).content(firstAdmin("owner@example.org")))
        .andExpect(status().isCreated());
    assertThat(jdbc.sql("SELECT role FROM users WHERE username = 'owner@example.org'").query(String.class).single()).isEqualTo("ADMIN");
    mvc.perform(get("/api/setup")).andExpect(jsonPath("$.firstAdmin").value(false));
    mvc.perform(post("/api/setup/first-admin").with(csrf()).contentType(JSON).content(firstAdmin("intruder@example.org")))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("already-set-up"));
    assertThat(jdbc.sql("SELECT count(*) FROM users WHERE username = 'intruder@example.org'").query(Long.class).single()).isZero();
    mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"owner@example.org\",\"password\":\"" + SECRET + "\"}")).andExpect(status().isOk());
  }

  @Test
  void aWeakPasswordOrABadAddressIsRefused() throws Exception {
    mvc.perform(post("/api/setup/first-admin").with(csrf()).contentType(JSON)
        .content("{\"email\":\"not-an-address\",\"password\":\"" + SECRET + "\"}")).andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.reason").value("email"));
    mvc.perform(post("/api/setup/first-admin").with(csrf()).contentType(JSON)
        .content("{\"email\":\"owner@example.org\",\"password\":\"short\"}")).andExpect(status().isBadRequest());
    assertThat(jdbc.sql("SELECT count(*) FROM users").query(Long.class).single()).isZero();
  }

  @Test
  void demoSignInIsClosedOutsideDevelopment() throws Exception {
    mvc.perform(post("/api/setup/demo/admin").with(csrf())).andExpect(status().isNotFound());
  }

  @Test
  void anAdministratorCanOpenSignUp() throws Exception {
    mvc.perform(post("/api/setup/first-admin").with(csrf()).contentType(JSON).content(firstAdmin("owner@example.org")))
        .andExpect(status().isCreated());
    MockHttpSession admin = (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"owner@example.org\",\"password\":\"" + SECRET + "\"}")).andReturn().getRequest().getSession(false);
    mvc.perform(get("/api/admin/access-sign-up").session(admin)).andExpect(jsonPath("$.open").value(false));
    mvc.perform(put("/api/admin/access-sign-up").session(admin).with(csrf()).contentType(JSON).content("{\"open\":true}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.open").value(true));
    mvc.perform(get("/api/admin/access-sign-up").session(admin)).andExpect(jsonPath("$.open").value(true));
  }
}
