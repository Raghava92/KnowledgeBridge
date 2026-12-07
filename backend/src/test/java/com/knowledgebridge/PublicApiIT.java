package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

/** The developer surface: the token check, the published API contract and the status the Developers tab reads. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {"kb.api.enabled=true", "kb.mcp.server-enabled=true", "KB_PUBLIC_URL=https://kb.example.com/"})
class PublicApiIT {
  private static final String PASSWORD = UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('dev@test.local', 'Dev Person', :p, 'USER')")
        .param("p", encoder.encode(PASSWORD)).update();
  }

  private MockHttpSession login() throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"dev@test.local\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  @Test
  void aTokenNamesItsOwner() throws Exception {
    MockHttpSession session = login();
    String created = mvc.perform(post("/api/me/tokens").session(session).with(csrf()).contentType("application/json")
        .content("{\"name\":\"script\",\"days\":7}")).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
    String token = mapper.readTree(created).path("secret").asText();

    mvc.perform(get("/api/v1/me")).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.error").value("unauthorized"));
    mvc.perform(get("/api/v1/me").header("Authorization", "Bearer kbp_wrong")).andExpect(status().isUnauthorized());
    mvc.perform(get("/api/v1/me").header("Authorization", "Bearer " + token)).andExpect(status().isOk())
        .andExpect(jsonPath("$.name").value("Dev Person")).andExpect(jsonPath("$.email").value("dev@test.local"))
        .andExpect(jsonPath("$.role").value("user"));
  }

  @Test
  void theContractIsPublishedAndDescribesEveryEndpoint() throws Exception {
    String spec = mvc.perform(get("/api/v1/openapi.yaml")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    assertThat(spec).startsWith("openapi: 3.1.0");
    for (String path : new String[] {"/api/v1/ask:", "/api/v1/search:", "/api/v1/items/{id}:", "/api/v1/folders:", "/api/v1/me:"}) {
      assertThat(spec).as(path).contains(path);
    }
  }

  @Test
  void theDevelopersTabReadsWhatIsSwitchedOn() throws Exception {
    mvc.perform(get("/api/developer").session(login())).andExpect(status().isOk())
        .andExpect(jsonPath("$.apiEnabled").value(true)).andExpect(jsonPath("$.mcpEnabled").value(true))
        .andExpect(jsonPath("$.perMinute").value(60)).andExpect(jsonPath("$.publicUrl").value("https://kb.example.com"));
    mvc.perform(get("/api/developer")).andExpect(status().isUnauthorized());
  }
}
