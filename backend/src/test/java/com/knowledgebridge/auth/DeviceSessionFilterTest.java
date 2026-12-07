package com.knowledgebridge.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

class DeviceSessionFilterTest {
  private final AtomicLong now = new AtomicLong(1_000_000);
  private final DeviceSessions devices = mock(DeviceSessions.class);
  private final DeviceSessionFilter filter = new DeviceSessionFilter(devices, now::get);
  private final UUID id = UUID.randomUUID();

  @AfterEach
  void clean() {
    SecurityContextHolder.clearContext();
  }

  private static void signedIn() {
    var principal = new KbPrincipal(1L, "a@test.local", "A", "USER", "x");
    SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(principal, null, List.of()));
  }

  private MockHttpServletResponse call(MockHttpServletRequest request) throws Exception {
    var response = new MockHttpServletResponse();
    filter.doFilter(request, response, new MockFilterChain());
    return response;
  }

  @Test
  void aSessionWithNoRowGetsOneOnItsFirstRequest() throws Exception {
    when(devices.register(eq(1L), any(), any())).thenReturn(id);
    var request = new MockHttpServletRequest();
    request.addHeader("User-Agent", "Firefox");
    request.getSession(true);
    signedIn();
    assertThat(call(request).getStatus()).isEqualTo(200);
    assertThat(DeviceSessionFilter.current(request.getSession())).isEqualTo(id);
    verify(devices).register(1L, "Firefox", "127.0.0.1");
  }

  @Test
  void aRevokedSessionIsEndedOnTheServer() throws Exception {
    var request = new MockHttpServletRequest();
    var session = request.getSession(true);
    session.setAttribute(DeviceSessionFilter.DEVICE, id);
    when(devices.isActive(id, 1L)).thenReturn(false);
    signedIn();
    var response = call(request);
    assertThat(response.getStatus()).isEqualTo(401);
    assertThat(response.getContentAsString()).contains("session-revoked");
    assertThat(((org.springframework.mock.web.MockHttpSession) session).isInvalid()).isTrue();
  }

  @Test
  void aLiveSessionPassesAndIsMarkedSeenAtMostOncePerMinute() throws Exception {
    var request = new MockHttpServletRequest();
    request.getSession(true).setAttribute(DeviceSessionFilter.DEVICE, id);
    when(devices.isActive(id, 1L)).thenReturn(true);
    signedIn();
    call(request);
    now.addAndGet(10_000);
    signedIn();
    call(request);
    verify(devices, times(1)).touch(id);
    now.addAndGet(61_000);
    signedIn();
    call(request);
    verify(devices, times(2)).touch(id);
  }

  @Test
  void backgroundPollingDoesNotCountAsActivity() throws Exception {
    var request = new MockHttpServletRequest();
    request.getSession(true).setAttribute(DeviceSessionFilter.DEVICE, id);
    request.addHeader("X-KB-Background", "true");
    when(devices.isActive(id, 1L)).thenReturn(true);
    signedIn();
    call(request);
    verify(devices, never()).touch(any());
  }

  @Test
  void anonymousRequestsAreNotTouched() throws Exception {
    assertThat(call(new MockHttpServletRequest()).getStatus()).isEqualTo(200);
    verify(devices, never()).register(anyLong(), any(), any());
  }
}
