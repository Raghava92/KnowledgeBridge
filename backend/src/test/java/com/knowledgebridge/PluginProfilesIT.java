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

/** One plugin with an API and an MCP connection, exactly one active; and S4 per-source access groups. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PluginProfilesIT {
  private static final String SECRET = UUID.randomUUID().toString();
  private static final String JSON = "application/json";
  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    insert("admin@test.local", "Admin", "ADMIN");
    insert("user@test.local", "Member", "USER");
    jdbc.sql("INSERT INTO access_groups(id, name) VALUES ('tg-docs', 'Docs'), ('tg-eng', 'Engineering')").update();
  }

  private void insert(String email, String name, String role) {
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
        .param("u", email).param("n", name).param("p", encoder.encode(SECRET)).param("r", role).update();
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
            .content("{\"email\":\"" + email + "\",\"password\":\"" + SECRET + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private JsonNode json(String body) throws Exception {
    return mapper.readTree(body);
  }

  private String restScopes() {
    return jdbc.sql("SELECT scopes FROM integrations WHERE provider = 'rest'").query(String.class).optional().orElse("[]");
  }

  private boolean mcpEnabled(String name) {
    return jdbc.sql("SELECT enabled FROM mcp_servers WHERE name = :n").param("n", name).query(Boolean.class).single();
  }

  @Test
  void aPluginKeepsBothConnectionsButOnlyTheActiveOneIsLive() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String created = mvc.perform(post("/api/admin/plugins").session(admin).with(csrf()).contentType(JSON).content("""
        {"name":"Google Docs","homepage":"https://docs.google.com","description":"Team documents",
         "api":{"listUrl":"http://127.0.0.1:9/docs","itemsPointer":"/data","groupId":"tg-docs"},
         "mcp":{"url":"http://127.0.0.1:9/mcp"},"active":"api"}"""))
        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    JsonNode plugin = json(created);
    // Any display name works: the key is made from it.
    assertThat(plugin.path("key").asText()).isEqualTo("google-docs");
    assertThat(plugin.path("api").path("groupId").asText()).isEqualTo("tg-docs");
    assertThat(plugin.path("mcp").path("groups").get(0).asText()).isEqualTo("kb-all");
    assertThat(plugin.path("enabled").asBoolean()).isFalse();
    assertThat(restScopes()).doesNotContain("google-docs");

    mvc.perform(put("/api/admin/plugins/google-docs/enabled").session(admin).with(csrf()).contentType(JSON)
        .content("{\"enabled\":true}")).andExpect(status().isOk());
    assertThat(restScopes()).contains("google-docs");
    assertThat(mcpEnabled("google-docs")).isFalse();

    mvc.perform(put("/api/admin/plugins/google-docs/active").session(admin).with(csrf()).contentType(JSON)
        .content("{\"active\":\"mcp\"}")).andExpect(status().isOk()).andExpect(jsonPath("$.active").value("mcp"));
    assertThat(restScopes()).doesNotContain("google-docs");
    assertThat(mcpEnabled("google-docs")).isTrue();

    // People see the switched-on plugin but none of its connection settings.
    JsonNode seen = json(mvc.perform(get("/api/plugins/custom").session(login("user@test.local"))).andExpect(status().isOk())
        .andReturn().getResponse().getContentAsString());
    assertThat(seen.size()).isEqualTo(1);
    assertThat(seen.get(0).path("api").isNull()).isTrue();
    assertThat(seen.get(0).path("mcp").isNull()).isTrue();
  }

  @Test
  void aBuiltInPluginCanUseItsMcpConnectionInsteadOfSyncing() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(put("/api/admin/plugins/slack/active").session(admin).with(csrf()).contentType(JSON)
        .content("{\"active\":\"mcp\"}")).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("needs-mcp"));
    mvc.perform(put("/api/admin/plugins/slack").session(admin).with(csrf()).contentType(JSON)
        .content("{\"mcp\":{\"url\":\"http://127.0.0.1:9/slack-mcp\"},\"active\":\"mcp\"}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.custom").value(false)).andExpect(jsonPath("$.active").value("mcp"));
    mvc.perform(put("/api/integrations/slack").session(admin).with(csrf()).contentType(JSON)
        .content("{\"scopes\":[\"#general\"],\"syncPolicy\":\"manual\",\"groupId\":\"tg-docs\"}")).andExpect(status().isOk())
        .andExpect(jsonPath("$.active").value("mcp"));
    mvc.perform(put("/api/integrations/slack/enabled").session(admin).with(csrf()).contentType(JSON)
        .content("{\"enabled\":true}")).andExpect(status().isOk());
    assertThat(mcpEnabled("slack-mcp")).isTrue();
    mvc.perform(post("/api/integrations/slack/sync").session(admin).with(csrf()))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("mcp-active"));
  }

  @Test
  void eachSourceCanGoToItsOwnGroupAndUnknownGroupsAreRefused() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(put("/api/integrations/github").session(admin).with(csrf()).contentType(JSON).content("""
        {"scopes":["acme/handbook","acme/api"],"syncPolicy":"manual","groupId":"tg-docs",
         "sourceGroups":{"acme/api":"tg-eng"}}""")).andExpect(status().isOk())
        .andExpect(jsonPath("$.sourceGroups['acme/api']").value("tg-eng"))
        .andExpect(jsonPath("$.groupId").value("tg-docs"));
    mvc.perform(put("/api/integrations/github").session(admin).with(csrf()).contentType(JSON).content("""
        {"scopes":["acme/handbook"],"syncPolicy":"manual","groupId":"tg-docs","sourceGroups":{"acme/handbook":"nope"}}"""))
        .andExpect(status().isBadRequest());
    mvc.perform(put("/api/integrations/github").session(admin).with(csrf()).contentType(JSON).content("""
        {"scopes":["acme/handbook"],"syncPolicy":"manual","groupId":"tg-docs","sourceGroups":{"acme/other":"tg-eng"}}"""))
        .andExpect(status().isBadRequest());
  }

  @Test
  void everyPluginCanBeTrashedRestoredOrDeletedAndABuiltInOneCanBeAddedBack() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    // An added plugin needs at least one connection.
    mvc.perform(post("/api/admin/plugins").session(admin).with(csrf()).contentType(JSON).content("{\"name\":\"Empty\"}"))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("needs-connection"));

    mvc.perform(put("/api/integrations/slack/enabled").session(admin).with(csrf()).contentType(JSON).content("{\"enabled\":true}"))
        .andExpect(status().isOk());
    mvc.perform(post("/api/admin/plugins/slack/trash").session(admin).with(csrf())).andExpect(status().isNoContent());
    JsonNode list = json(mvc.perform(get("/api/integrations").session(admin)).andReturn().getResponse().getContentAsString());
    assertThat(list.findValuesAsString("provider")).doesNotContain("slack");
    assertThat(jdbc.sql("SELECT enabled FROM integrations WHERE provider = 'slack'").query(Boolean.class).single()).isFalse();
    JsonNode trash = json(mvc.perform(get("/api/admin/plugins/trash").session(admin)).andReturn().getResponse().getContentAsString());
    assertThat(trash.get(0).path("key").asText()).isEqualTo("slack");
    assertThat(trash.get(0).path("name").asText()).isEqualTo("Slack");

    mvc.perform(post("/api/admin/plugins/slack/restore").session(admin).with(csrf())).andExpect(status().isOk());
    list = json(mvc.perform(get("/api/integrations").session(admin)).andReturn().getResponse().getContentAsString());
    assertThat(list.findValuesAsString("provider")).contains("slack");

    // Deleting a built-in plugin for good clears its settings; it can be added back, unconfigured.
    mvc.perform(put("/api/integrations/slack").session(admin).with(csrf()).contentType(JSON)
        .content("{\"scopes\":[\"#general\"],\"syncPolicy\":\"daily\",\"groupId\":\"tg-docs\"}")).andExpect(status().isOk());
    mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete("/api/admin/plugins/slack")
        .session(admin).with(csrf())).andExpect(status().isNoContent());
    assertThat(json(mvc.perform(get("/api/admin/plugins/removed").session(admin)).andReturn().getResponse().getContentAsString())
        .get(0).asText()).isEqualTo("slack");
    mvc.perform(post("/api/admin/plugins/slack/add-back").session(admin).with(csrf())).andExpect(status().isOk());
    JsonNode back = json(mvc.perform(get("/api/integrations").session(admin)).andReturn().getResponse().getContentAsString());
    JsonNode slack = null;
    for (JsonNode item : back) if ("slack".equals(item.path("provider").asText())) slack = item;
    assertThat(slack).isNotNull();
    assertThat(slack.path("scopes").size()).isZero();
    assertThat(slack.path("groupId").isNull()).isTrue();

    // A built-in plugin is edited like an added one: name, home page and description.
    mvc.perform(put("/api/admin/plugins/github").session(admin).with(csrf()).contentType(JSON)
        .content("{\"name\":\"Code\",\"homepage\":\"https://github.com\",\"description\":\"Repositories\"}"))
        .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Code")).andExpect(jsonPath("$.homepage").value("https://github.com"));
  }
}
