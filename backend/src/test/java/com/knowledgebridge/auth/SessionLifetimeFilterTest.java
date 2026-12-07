package com.knowledgebridge.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

class SessionLifetimeFilterTest {
  private final AtomicLong now = new AtomicLong(1_000_000);
  private final SessionLifetimeFilter filter = new SessionLifetimeFilter(Duration.ofMinutes(30), Duration.ofHours(8), Duration.ofHours(24), now::get);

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

  @Test
  void anAdminIsSignedOutAfterThirtyIdleMinutes() throws Exception {
    var request = new MockHttpServletRequest();
    request.getSession(true);
    signedIn("ADMIN");
    assertThat(call(request).getStatus()).isEqualTo(200);
    now.addAndGet(Duration.ofMinutes(31).toMillis());
    signedIn("ADMIN");
    var response = call(request);
    assertThat(response.getStatus()).isEqualTo(401);
    assertThat(response.getContentAsString()).contains("session-expired");
  }

  @Test
  void activityKeepsAnAdminSessionOpenUntilTheTotalLimit() throws Exception {
    var request = new MockHttpServletRequest();
    request.getSession(true);
    for (int i = 0; i < 15; i++) {
      signedIn("ADMIN");
      assertThat(call(request).getStatus()).isEqualTo(200);
      now.addAndGet(Duration.ofMinutes(29).toMillis());
    }
    now.addAndGet(Duration.ofMinutes(60).toMillis());
    signedIn("ADMIN"); // past 8 hours in total even though the person was active
    assertThat(call(request).getStatus()).isEqualTo(401);
  }

  @Test
  void backgroundPollingDoesNotKeepAnAdminSessionAlive() throws Exception {
    var request = new MockHttpServletRequest();
    request.getSession(true);
    signedIn("ADMIN");
    call(request);
    for (int i = 0; i < 4; i++) {
      now.addAndGet(Duration.ofMinutes(10).toMillis());
      var poll = new MockHttpServletRequest();
      poll.setSession(request.getSession());
      poll.addHeader("X-KB-Background", "true");
      signedIn("ADMIN");
      if (i < 2) assertThat(call(poll).getStatus()).isEqualTo(200);
    }
    signedIn("ADMIN");
    assertThat(call(request).getStatus()).isEqualTo(401);
  }

  @Test
  void anOrdinaryPersonHasNoIdleLimitHereButAnEndAfterOneDay() throws Exception {
    var request = new MockHttpServletRequest();
    request.getSession(true);
    signedIn("USER");
    call(request);
    now.addAndGet(Duration.ofHours(5).toMillis());
    signedIn("USER");
    assertThat(call(request).getStatus()).isEqualTo(200);
    now.addAndGet(Duration.ofHours(20).toMillis());
    signedIn("USER");
    assertThat(call(request).getStatus()).isEqualTo(401);
  }

  @Test
  void anonymousRequestsAreNotTouched() throws Exception {
    assertThat(call(new MockHttpServletRequest()).getStatus()).isEqualTo(200);
  }
}
