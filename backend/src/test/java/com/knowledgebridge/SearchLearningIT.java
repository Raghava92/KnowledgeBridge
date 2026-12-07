package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.knowledgebridge.auth.UserRepository;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.quality.SearchLearning;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Feedback is recorded for everyone and reviewed by administrators; synonyms expand searches. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SearchLearningIT {
  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired UserRepository users;
  @Autowired SearchLearning learning;
  @MockitoBean GbrainIndex index;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("DELETE FROM search_feedback").update();
    jdbc.sql("DELETE FROM search_synonyms").update();
    for (String[] u : new String[][] {{"fb-user@test.local", "USER"}, {"fb-admin@test.local", "ADMIN"}}) {
      jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u, :u, :p, :r)")
          .param("u", u[0]).param("p", encoder.encode(UUID.randomUUID().toString())).param("r", u[1]).update();
    }
  }

  @Test
  void feedbackIsRecordedAndOnlyAdministratorsReviewIt() throws Exception {
    var member = users.findByEmail("fb-user@test.local").orElseThrow();
    var admin = users.findByEmail("fb-admin@test.local").orElseThrow();
    mvc.perform(post("/api/query/feedback").with(user(member)).with(csrf()).contentType("application/json")
        .content("{\"question\":\"How much PTO do I get?\",\"kind\":\"not_helpful\",\"comment\":\"wrong policy\"}"))
        .andExpect(status().isNoContent());
    mvc.perform(post("/api/query/feedback").with(user(member)).with(csrf()).contentType("application/json")
        .content("{\"question\":\"q\",\"kind\":\"spam\"}")).andExpect(status().isBadRequest());
    mvc.perform(get("/api/admin/search-feedback").with(user(member))).andExpect(status().isForbidden());
    mvc.perform(get("/api/admin/search-feedback").with(user(admin))).andExpect(status().isOk())
        .andExpect(jsonPath("$.counts.not_helpful").value(1)).andExpect(jsonPath("$.items[0].question").value("How much PTO do I get?"));
  }

  @Test
  void synonymsTurnCompanyWordsIntoExtraWordings() throws Exception {
    var admin = users.findByEmail("fb-admin@test.local").orElseThrow();
    mvc.perform(put("/api/admin/synonyms/PTO").with(user(admin)).with(csrf()).contentType("application/json")
        .content("{\"expansion\":\"annual leave\"}")).andExpect(status().isOk()).andExpect(jsonPath("$[0].term").value("PTO"));
    assertThat(learning.expansions("How much pto do I get?")).containsExactly("How much annual leave do I get?");
    assertThat(learning.expansions("What is the PTOX code?")).isEmpty();
  }
}
