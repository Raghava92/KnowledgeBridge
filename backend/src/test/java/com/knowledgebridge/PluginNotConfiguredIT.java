package com.knowledgebridge;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/** Without an OAuth application configured on the server, no plugin can start a connection. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PluginNotConfiguredIT {
  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  /** Made fresh for every run, so no password is written in the source. */
  private static final String SECRET = java.util.UUID.randomUUID().toString();

  @Autowired PasswordEncoder encoder;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('admin@test.local','Admin',:p,'ADMIN')")
        .param("p", encoder.encode(SECRET)).update();
  }

  @Test
  void connectingIsRefusedWithAClearReasonForEveryProvider() throws Exception {
    MockHttpSession admin = (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
        .content("{\"email\":\"admin@test.local\",\"password\":\"" + SECRET + "\"}")).andExpect(status().isOk()).andReturn().getRequest().getSession(false);
    for (String provider : new String[] {"github", "slack", "confluence", "jira", "drive", "teams", "gmail", "outlook", "onedrive"}) {
      mvc.perform(post("/api/integrations/" + provider + "/connect").session(admin).with(csrf()))
          .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("provider-not-configured"));
    }
    mvc.perform(get("/api/integrations").session(admin)).andExpect(jsonPath("$.length()").value(10))
        .andExpect(jsonPath("$[0].provider").value("teams")).andExpect(jsonPath("$[2].provider").value("github"))
        // The page says "Setup needed" up front instead of offering a Connect button that can only fail.
        .andExpect(jsonPath("$[?(@.provider == 'github')].signIn").value("missing"))
        .andExpect(jsonPath("$[?(@.provider == 'teams')].signIn").value("missing"))
        .andExpect(jsonPath("$[?(@.provider == 'rest')].signIn").value("none"));
    mvc.perform(post("/api/integrations/telegram/connect").session(admin).with(csrf())).andExpect(status().isNotFound());
  }
}
