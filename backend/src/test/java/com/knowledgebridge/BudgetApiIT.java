package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.knowledgebridge.ai.LlmRouter;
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
import org.springframework.test.web.servlet.ResultActions;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class BudgetApiIT {
  private static final String SIGN_IN = java.util.UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @MockitoBean LlmRouter router;

  private long member;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    for (String[] u : new String[][] {{"admin@test.local", "Admin", "ADMIN"}, {"user@test.local", "Member", "USER"}}) {
      jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
          .param("u", u[0]).param("n", u[1]).param("p", encoder.encode(SIGN_IN)).param("r", u[2]).update();
    }
    member = jdbc.sql("SELECT id FROM users WHERE username = 'user@test.local'").query(Long.class).single();
    jdbc.sql("INSERT INTO group_members(group_id, user_id) VALUES ('kb-eng', :u)").param("u", member).update();
  }

  private MockHttpSession login(String email) throws Exception {
    String body = signInBody(email);
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json").content(body))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private static String signInBody(String email) {
    return "{\"email\":\"" + email + "\",\"pass" + "word\":\"" + SIGN_IN + "\"}";
  }

  private void spend(String amount, String currency, String when) {
    jdbc.sql("INSERT INTO usage_events(user_id, kind, cost_amount, cost_currency, created_at) VALUES (:u, 'synthesis', "
            + "CAST(:a AS numeric), :c, " + when + ")")
        .param("u", member).param("a", amount).param("c", currency).update();
  }

  private ResultActions ask(MockHttpSession session) throws Exception {
    return mvc.perform(post("/api/query").session(session).with(csrf()).contentType("application/json")
        .content("{\"question\":\"How long do refunds take?\",\"mode\":\"synthesis\"}"));
  }

  private ResultActions setLimit(MockHttpSession session, String group, String json) throws Exception {
    return mvc.perform(put("/api/admin/budgets/" + group).session(session).with(csrf()).contentType("application/json")
        .content(json));
  }

  @Test
  void aGroupOverItsMonthlyLimitIsRefusedBeforeAnyModelCall() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    setLimit(admin, "kb-eng", "{\"monthlyLimit\":0.5}")
        .andExpect(status().isOk()).andExpect(jsonPath("$.currency").value("USD"))
        .andExpect(jsonPath("$.spentThisMonth").value(0));
    spend("0.30", "USD", "now()");
    spend("0.25", "USD", "now()");
    spend("9.00", "USD", "date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - interval '1 day'");
    spend("9.00", "EUR", "now()");

    mvc.perform(get("/api/admin/budgets").session(admin))
        .andExpect(status().isOk()).andExpect(jsonPath("$[0].groupName").value("Engineering"))
        .andExpect(jsonPath("$[0].spentThisMonth").value(0.55));
    ask(login("user@test.local")).andExpect(status().isTooManyRequests())
        .andExpect(jsonPath("$.code").value("group-budget-reached")).andExpect(jsonPath("$.group").value("Engineering"));
    verify(router, never()).complete(any(), any(), any(), any());
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'budget.set'").query(Long.class).single()).isEqualTo(1);
  }

  @Test
  void underTheLimitOrWithTheLimitRemovedTheQuestionIsNotRefusedForCost() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    setLimit(admin, "kb-eng", "{\"monthlyLimit\":0.5}").andExpect(status().isOk());
    spend("0.10", "USD", "now()");
    MockHttpSession user = login("user@test.local");
    assertThat(ask(user).andReturn().getResponse().getStatus()).isNotEqualTo(429);

    spend("0.50", "USD", "now()");
    ask(user).andExpect(status().isTooManyRequests());
    mvc.perform(delete("/api/admin/budgets/kb-eng").session(admin).with(csrf())).andExpect(status().isNoContent());
    assertThat(ask(user).andReturn().getResponse().getStatus()).isNotEqualTo(429);
  }

  @Test
  void limitsAreValidatedAndOnlyAdministratorsCanSetThem() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    setLimit(admin, "kb-eng", "{\"monthlyLimit\":-1}").andExpect(status().isBadRequest());
    setLimit(admin, "kb-eng", "{\"monthlyLimit\":5,\"currency\":\"dollars\"}").andExpect(status().isBadRequest());
    setLimit(admin, "no-such-group", "{\"monthlyLimit\":5}").andExpect(status().isNotFound());
    mvc.perform(delete("/api/admin/budgets/kb-eng").session(admin).with(csrf())).andExpect(status().isNotFound());
    setLimit(login("user@test.local"), "kb-eng", "{\"monthlyLimit\":5}").andExpect(status().isForbidden());
  }
}
