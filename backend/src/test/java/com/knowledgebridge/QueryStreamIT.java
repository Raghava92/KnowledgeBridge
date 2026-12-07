package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.knowledgebridge.auth.UserRepository;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.query.AnswerService;
import com.knowledgebridge.query.QueryController;
import java.util.List;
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

/** The streaming query sends stages and sources first, then the verified result, as server-sent events. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class QueryStreamIT {
  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired UserRepository users;
  @MockitoBean GbrainIndex index;
  @MockitoBean AnswerService answers;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES ('s@test.local', 'S', :p, 'USER')")
        .param("p", encoder.encode(UUID.randomUUID().toString())).update();
  }

  @Test
  void stagesAndSourcesArriveBeforeTheResult() throws Exception {
    var source = new QueryController.SourceView("11111111-1111-1111-1111-111111111111", "Refund policy", "note", "s", "2026-11-01", 1, "");
    when(answers.answer(any(), anyString(), anyString(), any(), any(), anyBoolean(), any(), anyBoolean(), any())).thenAnswer(call -> {
      AnswerService.PROGRESS.get().stage("searching");
      AnswerService.PROGRESS.get().sources(List.of(source));
      AnswerService.PROGRESS.get().stage("writing");
      return new AnswerService.Outcome(new QueryController.Result("answer", null, "Refunds take five days.", null, List.of(),
          List.of(source), null), 0, 0);
    });
    var principal = users.findByEmail("s@test.local").orElseThrow();
    var started = mvc.perform(post("/api/query/stream").with(user(principal)).with(csrf()).contentType("application/json")
        .content("{\"question\":\"How long do refunds take?\",\"mode\":\"synthesis\",\"entitySearch\":false}"))
        .andExpect(request().asyncStarted()).andReturn();
    String body = mvc.perform(asyncDispatch(started)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    assertThat(body).contains("event:stage").contains("\"searching\"").contains("event:sources").contains("Refund policy")
        .contains("event:result").contains("Refunds take five days.");
    assertThat(body.indexOf("event:sources")).isLessThan(body.indexOf("event:result"));
  }

  @Test
  void streamingNeedsSignInAndCsrf() throws Exception {
    mvc.perform(post("/api/query/stream").contentType("application/json").content("{\"question\":\"q\",\"mode\":\"synthesis\"}"))
        .andExpect(status().isForbidden());
  }
}
