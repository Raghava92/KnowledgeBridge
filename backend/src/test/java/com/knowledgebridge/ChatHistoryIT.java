package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.knowledgebridge.gbrain.GbrainIndex;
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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Chat history on the server: kept per person, and nobody can read, change or delete another person's chats. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ChatHistoryIT {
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
    for (String email : new String[] {"ana@test.local", "bo@test.local"}) {
      jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u, :u, :p, 'USER')")
          .param("u", email).param("p", encoder.encode(SECRET)).update();
    }
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"" + email + "\",\"password\":\"" + SECRET + "\"}")).andExpect(status().isOk())
        .andReturn().getRequest().getSession(false);
  }

  private static String chat(String id, String title) {
    return "{\"id\":\"" + id + "\",\"title\":\"" + title + "\",\"turns\":[{\"id\":\"t1\",\"input\":{\"question\":\"Leave days?\"}}]}";
  }

  @Test
  void chatsAreKeptPerPersonAndSurviveANewSession() throws Exception {
    String id = UUID.randomUUID().toString();
    MockHttpSession ana = login("ana@test.local");
    mvc.perform(put("/api/chats/" + id).session(ana).with(csrf()).contentType(JSON).content(chat(id, "Leave"))).andExpect(status().isNoContent());
    mvc.perform(put("/api/chats/" + id).session(ana).with(csrf()).contentType(JSON).content(chat(id, "Leave policy")))
        .andExpect(status().isNoContent());
    MockHttpSession later = login("ana@test.local");
    mvc.perform(get("/api/chats").session(later)).andExpect(jsonPath("$.length()").value(1))
        .andExpect(jsonPath("$[0].id").value(id)).andExpect(jsonPath("$[0].body.title").value("Leave policy"));
  }

  @Test
  void anotherPersonCannotReadChangeOrDeleteAChat() throws Exception {
    String id = UUID.randomUUID().toString();
    MockHttpSession ana = login("ana@test.local");
    MockHttpSession bo = login("bo@test.local");
    mvc.perform(put("/api/chats/" + id).session(ana).with(csrf()).contentType(JSON).content(chat(id, "Private"))).andExpect(status().isNoContent());
    mvc.perform(get("/api/chats").session(bo)).andExpect(jsonPath("$.length()").value(0));
    mvc.perform(put("/api/chats/" + id).session(bo).with(csrf()).contentType(JSON).content(chat(id, "Taken over"))).andExpect(status().isNotFound());
    mvc.perform(delete("/api/chats/" + id).session(bo).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(delete("/api/chats").session(bo).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/chats").session(ana)).andExpect(jsonPath("$[0].body.title").value("Private"));
    mvc.perform(get("/api/chats")).andExpect(status().isUnauthorized());
  }

  @Test
  void aBodyForAnotherIdOrNotAnObjectIsRefusedAndClearRemovesEverything() throws Exception {
    String id = UUID.randomUUID().toString();
    MockHttpSession ana = login("ana@test.local");
    mvc.perform(put("/api/chats/" + id).session(ana).with(csrf()).contentType(JSON).content(chat(UUID.randomUUID().toString(), "x")))
        .andExpect(status().isBadRequest());
    mvc.perform(put("/api/chats/" + id).session(ana).with(csrf()).contentType(JSON).content("[1,2]")).andExpect(status().isBadRequest());
    mvc.perform(put("/api/chats/" + id).session(ana).with(csrf()).contentType(JSON).content(chat(id, "Keep"))).andExpect(status().isNoContent());
    mvc.perform(delete("/api/chats").session(ana).with(csrf())).andExpect(status().isNoContent());
    assertThat(jdbc.sql("SELECT count(*) FROM chats").query(Long.class).single()).isZero();
  }
}
