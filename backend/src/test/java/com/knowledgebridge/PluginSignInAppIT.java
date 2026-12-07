package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

/**
 * An administrator registers a built-in plugin's sign-in application inside the app: the plugins that share it become ready
 * at once, sign-in goes to the stored directory with the stored client ID, the secret is never returned or stored in the
 * clear, and removing the registration puts the plugins back to "setup needed".
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {"KB_SECRET_KEY=MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=", "KB_PUBLIC_URL=http://localhost:5173"})
class PluginSignInAppIT {
  /** Made fresh for every run, so no password or client secret is written in the source. */
  private static final String PASSWORD = UUID.randomUUID().toString();
  private static final String CLIENT_SECRET = "cs-" + UUID.randomUUID();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("DELETE FROM app_settings WHERE key = 'plugin_oauth_apps'").update();
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('admin@test.local','Admin',:p,'ADMIN')")
        .param("p", encoder.encode(PASSWORD)).update();
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('member@test.local','Member',:p,'USER')")
        .param("p", encoder.encode(PASSWORD)).update();
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
        .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}")).andExpect(status().isOk())
        .andReturn().getRequest().getSession(false);
  }

  @Test
  void aRegistrationStoredInTheAppMakesItsPluginsReady() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(get("/api/admin/plugin-apps").session(admin)).andExpect(status().isOk())
        .andExpect(jsonPath("$[0].id").value("microsoft")).andExpect(jsonPath("$[0].ready").value(false))
        .andExpect(jsonPath("$[0].redirectUris[0]").value("http://localhost:5173/api/integrations/teams/callback"));

    String saved = mvc.perform(put("/api/admin/plugin-apps/microsoft").session(admin).with(csrf()).contentType("application/json")
        .content("{\"clientId\":\"app-123\",\"clientSecret\":\"" + CLIENT_SECRET + "\",\"directory\":\"contoso.onmicrosoft.com\"}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$[0].ready").value(true)).andExpect(jsonPath("$[0].secretSet").value(true))
        .andReturn().getResponse().getContentAsString();
    assertThat(saved).doesNotContain(CLIENT_SECRET);
    assertThat(jdbc.sql("SELECT value FROM app_settings WHERE key = 'plugin_oauth_apps'").query(String.class).single())
        .doesNotContain(CLIENT_SECRET);

    mvc.perform(get("/api/integrations").session(admin))
        .andExpect(jsonPath("$[?(@.provider == 'teams')].signIn").value("ready"))
        .andExpect(jsonPath("$[?(@.provider == 'onedrive')].signIn").value("ready"))
        .andExpect(jsonPath("$[?(@.provider == 'github')].signIn").value("missing"));
    String url = mvc.perform(post("/api/integrations/teams/connect").session(admin).with(csrf())).andExpect(status().isOk())
        .andReturn().getResponse().getContentAsString();
    assertThat(url).contains("/contoso.onmicrosoft.com/oauth2/v2.0/authorize").contains("client_id=app-123");

    mvc.perform(delete("/api/admin/plugin-apps/microsoft").session(admin).with(csrf())).andExpect(status().isOk())
        .andExpect(jsonPath("$[0].ready").value(false));
    mvc.perform(get("/api/integrations").session(admin)).andExpect(jsonPath("$[?(@.provider == 'teams')].signIn").value("missing"));
  }

  @Test
  void badInputAndMembersAreRefused() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(put("/api/admin/plugin-apps/microsoft").session(admin).with(csrf()).contentType("application/json")
        .content("{\"clientId\":\"app-123\",\"clientSecret\":\"" + CLIENT_SECRET + "\",\"directory\":\"not a directory\"}"))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("directory"));
    mvc.perform(put("/api/admin/plugin-apps/github").session(admin).with(csrf()).contentType("application/json")
        .content("{\"clientId\":\"gh-1\",\"clientSecret\":\"\"}"))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("client-secret"));
    mvc.perform(put("/api/admin/plugin-apps/dropbox").session(admin).with(csrf()).contentType("application/json")
        .content("{\"clientId\":\"x\",\"clientSecret\":\"y\"}")).andExpect(status().isBadRequest());

    MockHttpSession member = login("member@test.local");
    mvc.perform(get("/api/admin/plugin-apps").session(member)).andExpect(status().isForbidden());
    mvc.perform(put("/api/admin/plugin-apps/github").session(member).with(csrf()).contentType("application/json")
        .content("{\"clientId\":\"gh-1\",\"clientSecret\":\"" + CLIENT_SECRET + "\"}")).andExpect(status().isForbidden());
  }
}
