package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.util.Base64;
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
import org.springframework.test.web.servlet.MockMvc;

/** Administrators rename plugins and give models and plugins icons; everyone else sees only switched-on plugins. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AppearanceIT {
  private static final String SECRET = UUID.randomUUID().toString();
  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    insert("admin@test.local", "Admin", "ADMIN");
    insert("user@test.local", "Member", "USER");
    jdbc.sql("INSERT INTO integrations(provider, enabled) VALUES ('slack', TRUE), ('github', FALSE)").update();
  }

  private void insert(String email, String name, String role) {
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
        .param("u", email).param("n", name).param("p", encoder.encode(SECRET)).param("r", role).update();
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"" + email + "\",\"password\":\"" + SECRET + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private JsonNode plugins(MockHttpSession session) throws Exception {
    return mapper.readTree(mvc.perform(get("/api/integrations").session(session)).andExpect(status().isOk())
        .andReturn().getResponse().getContentAsString());
  }

  private JsonNode find(JsonNode list, String provider) {
    for (JsonNode item : list) if (provider.equals(item.path("provider").asText())) return item;
    return null;
  }

  @Test
  void anAdministratorRenamesAPluginAndGivesItAnIconThatEveryoneSees() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(put("/api/admin/appearance/plugin/slack").session(admin).with(csrf()).contentType("application/json")
        .content("{\"name\":\"Team chat\",\"icon\":\"icon:chat\"}")).andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Team chat"));

    JsonNode seen = find(plugins(login("user@test.local")), "slack");
    assertThat(seen.path("name").asText()).isEqualTo("Team chat");
    assertThat(seen.path("icon").asText()).isEqualTo("icon:chat");

    // Clearing both goes back to the built-in name and the automatic icon.
    mvc.perform(put("/api/admin/appearance/plugin/slack").session(admin).with(csrf()).contentType("application/json")
        .content("{\"name\":\"\",\"icon\":\"\"}")).andExpect(status().isOk());
    JsonNode reset = find(plugins(admin), "slack");
    assertThat(reset.path("name").asText()).isEqualTo("Slack");
    assertThat(reset.path("icon").isNull()).isTrue();
  }

  @Test
  void peopleSeeOnlySwitchedOnPluginsAndCannotChangeHowAnythingLooks() throws Exception {
    MockHttpSession member = login("user@test.local");
    JsonNode list = plugins(member);
    assertThat(find(list, "slack")).isNotNull();
    assertThat(find(list, "github")).isNull();
    assertThat(find(plugins(login("admin@test.local")), "github")).isNotNull();
    mvc.perform(put("/api/admin/appearance/plugin/slack").session(member).with(csrf()).contentType("application/json")
        .content("{\"name\":\"Mine\"}")).andExpect(status().isForbidden());
  }

  @Test
  void onlySmallImagesOrBuiltInIconsAreAccepted() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String small = "data:image/png;base64," + Base64.getEncoder().encodeToString(new byte[200]);
    mvc.perform(put("/api/admin/appearance/model/m-1").session(admin).with(csrf()).contentType("application/json")
        .content("{\"icon\":\"" + small + "\"}")).andExpect(status().isOk());
    String large = "data:image/png;base64," + Base64.getEncoder().encodeToString(new byte[60 * 1024]);
    mvc.perform(put("/api/admin/appearance/model/m-1").session(admin).with(csrf()).contentType("application/json")
        .content("{\"icon\":\"" + large + "\"}")).andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("icon-too-large"));
    mvc.perform(put("/api/admin/appearance/model/m-1").session(admin).with(csrf()).contentType("application/json")
        .content("{\"icon\":\"javascript:alert(1)\"}")).andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.code").value("invalid-icon"));
    mvc.perform(put("/api/admin/appearance/thing/m-1").session(admin).with(csrf()).contentType("application/json")
        .content("{\"icon\":\"icon:chat\"}")).andExpect(status().isBadRequest());
  }
}
