package com.knowledgebridge.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

class StepUpFilterTest {
  private final AtomicLong now = new AtomicLong(1_000_000);
  private boolean usesPassword = true;
  private final StepUpFilter filter = new StepUpFilter(now::get, true, id -> usesPassword);

  @AfterEach
  void clean() {
    SecurityContextHolder.clearContext();
  }

  private static void signedIn(String role) {
    var principal = new KbPrincipal(1L, "a@test.local", "A", role, "x");
    SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(principal, null, List.of()));
  }

  private MockHttpServletResponse call(MockHttpServletRequest request) throws Exception {
    var response = new MockHttpServletResponse();
    filter.doFilter(request, response, new MockFilterChain());
    return response;
  }

  private static MockHttpServletRequest request(String method, String path) {
    var request = new MockHttpServletRequest(method, path);
    request.getSession(true);
    return request;
  }

  @Test
  void anAdministratorCanSwitchTheRecheckOffButOnlyWithOneLastCheck() throws Exception {
    signedIn("ADMIN");
    var on = new java.util.concurrent.atomic.AtomicBoolean(true);
    var switchable = new StepUpFilter(now::get, true, id -> usesPassword, on::get);
    var off = new MockHttpServletResponse();
    switchable.doFilter(request("PUT", "/api/admin/security/step-up"), off, new MockFilterChain());
    assertThat(off.getStatus()).isEqualTo(403);
    on.set(false);
    var deleted = new MockHttpServletResponse();
    switchable.doFilter(request("DELETE", "/api/admin/users/7"), deleted, new MockFilterChain());
    assertThat(deleted.getStatus()).isEqualTo(200);
  }

  @Test
  void aSensitiveActionNeedsAPasswordCheckFirst() throws Exception {
    signedIn("ADMIN");
    var response = call(request("DELETE", "/api/admin/users/7"));
    assertThat(response.getStatus()).isEqualTo(403);
    assertThat(response.getContentAsString()).contains("step-up-required");
  }

  @Test
  void theWindowOpensForTenMinutesAndThenCloses() throws Exception {
    signedIn("ADMIN");
    var request = request("DELETE", "/api/admin/models/abc/permanent");
    StepUpFilter.grant(request.getSession(), now.get());
    assertThat(call(request).getStatus()).isEqualTo(200);
    now.addAndGet(9 * 60_000L);
    assertThat(call(request).getStatus()).isEqualTo(200);
    now.addAndGet(2 * 60_000L);
    assertThat(call(request).getStatus()).isEqualTo(403);
  }

  @Test
  void theWindowBelongsToTheSessionThatOpenedIt() throws Exception {
    signedIn("ADMIN");
    StepUpFilter.grant(request("POST", "/x").getSession(), now.get());
    assertThat(call(request("DELETE", "/api/admin/groups/g1")).getStatus()).isEqualTo(403);
  }

  @Test
  void ordinaryAdminWorkIsNotAsked() throws Exception {
    signedIn("ADMIN");
    assertThat(call(request("GET", "/api/admin/users")).getStatus()).isEqualTo(200);
    assertThat(call(request("PUT", "/api/admin/models/order")).getStatus()).isEqualTo(200);
    assertThat(call(request("POST", "/api/admin/models/abc/test")).getStatus()).isEqualTo(200);
  }

  @Test
  void changingOrAddingAModelKeyIsAsked() throws Exception {
    signedIn("ADMIN");
    assertThat(call(request("POST", "/api/admin/models")).getStatus()).isEqualTo(403);
    assertThat(call(request("PUT", "/api/admin/models/abc")).getStatus()).isEqualTo(403);
  }

  @Test
  void privacyToolsAndPolicyChangesAreAsked() throws Exception {
    signedIn("ADMIN");
    assertThat(call(request("GET", "/api/admin/personal-data/7")).getStatus()).isEqualTo(403);
    assertThat(call(request("POST", "/api/admin/personal-data/7/erase")).getStatus()).isEqualTo(403);
    assertThat(call(request("PUT", "/api/admin/data-policy/documents/abc")).getStatus()).isEqualTo(403);
    assertThat(call(request("PUT", "/api/admin/data-policy/models/abc")).getStatus()).isEqualTo(403);
    assertThat(call(request("PUT", "/api/admin/data-policy/folders/abc")).getStatus()).isEqualTo(403);
    assertThat(call(request("GET", "/api/admin/data-policy/documents")).getStatus()).isEqualTo(200);
  }

  @Test
  void aPersonWithNoPasswordNeedsAFreshSignInInsteadAndIsToldSo() throws Exception {
    usesPassword = false;
    signedIn("ADMIN");
    var fresh = request("DELETE", "/api/admin/users/7");
    fresh.getSession().setAttribute(SessionLifetimeFilter.STARTED, now.get());
    assertThat(call(fresh).getStatus()).as("signed in a moment ago").isEqualTo(200);

    now.addAndGet(11 * 60_000L);
    var response = call(fresh);
    assertThat(response.getStatus()).as("signed in eleven minutes ago").isEqualTo(403);
    assertThat(response.getContentAsString()).contains("step-up-required").contains("\"method\":\"sign-in\"");

    var unknownStart = request("DELETE", "/api/admin/users/7");
    assertThat(call(unknownStart).getStatus()).as("no recorded sign-in time").isEqualTo(403);
  }

  @Test
  void aPersonWhoCanTypeAPasswordIsToldToTypeIt() throws Exception {
    signedIn("ADMIN");
    var response = call(request("DELETE", "/api/admin/users/7"));
    assertThat(response.getContentAsString()).contains("\"method\":\"typed\"");
    var fresh = request("DELETE", "/api/admin/users/7");
    fresh.getSession().setAttribute(SessionLifetimeFilter.STARTED, now.get());
    assertThat(call(fresh).getStatus()).as("a fresh sign-in does not replace the typed check").isEqualTo(403);
  }

  @Test
  void theSwitchOffOnlyTheTestProfileUsesLetsEverythingThrough() throws Exception {
    var off = new StepUpFilter(now::get, false, id -> true);
    signedIn("ADMIN");
    var response = new MockHttpServletResponse();
    off.doFilter(request("DELETE", "/api/admin/users/7"), response, new MockFilterChain());
    assertThat(response.getStatus()).isEqualTo(200);
  }

  @Test
  void secondsLeftCountsDown() {
    var session = request("GET", "/").getSession();
    assertThat(StepUpFilter.secondsLeft(session, now.get())).isZero();
    StepUpFilter.grant(session, now.get());
    assertThat(StepUpFilter.secondsLeft(session, now.get() + 60_000)).isEqualTo(540);
  }
}
