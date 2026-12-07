package com.knowledgebridge.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.knowledgebridge.ai.EndpointGuard.EndpointRejected;
import java.net.URI;
import java.net.http.HttpRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Outbound request URLs: only public https addresses, whatever name or form the address is written in. */
class EgressGuardTest {
  /** The flag is static, and a Spring test context earlier in the same JVM switches it on, so every test starts from off. */
  @BeforeEach
  @AfterEach
  void reset() {
    EndpointGuard.allowLoopback(false);
  }

  private static void check(String url) {
    EndpointGuard.checkUrl(URI.create(url));
  }

  @Test
  void aPublicHttpsAddressPasses() {
    assertThatCode(() -> check("https://8.8.8.8/path")).doesNotThrowAnyException();
  }

  @Test
  void privateLoopbackLinkLocalAndMetadataAddressesAreRefused() {
    for (String url : new String[] {"https://10.0.0.5/", "https://192.168.1.1/", "https://172.16.0.9/", "https://127.0.0.1/",
        "https://169.254.169.254/latest/meta-data/", "https://100.64.0.1/", "https://0.0.0.0/", "https://[::1]/", "https://[fd00::1]/",
        "https://[::ffff:10.0.0.1]/", "https://[::ffff:169.254.169.254]/"}) {
      assertThatThrownBy(() -> check(url)).as(url).isInstanceOf(EndpointRejected.class);
    }
  }

  @Test
  void plainHttpToAPublicAddressIsRefused() {
    assertThatThrownBy(() -> check("http://8.8.8.8/")).isInstanceOf(EndpointRejected.class).hasMessage("https-required");
  }

  @Test
  void credentialsInTheUrlAreRefused() {
    assertThatThrownBy(() -> check("https://user:pass@8.8.8.8/")).isInstanceOf(EndpointRejected.class);
  }

  @Test
  void aNameThatDoesNotResolveIsRefused() {
    assertThatThrownBy(() -> check("https://no-such-host.invalid/")).isInstanceOf(EndpointRejected.class).hasMessage("unresolvable-host");
  }

  @Test
  void loopbackOverHttpPassesOnlyWhenSwitchedOnAndNothingElsePrivateDoes() {
    assertThatThrownBy(() -> check("http://127.0.0.1:8080/")).isInstanceOf(EndpointRejected.class);
    EndpointGuard.allowLoopback(true);
    assertThatCode(() -> check("http://127.0.0.1:8080/")).doesNotThrowAnyException();
    assertThatThrownBy(() -> check("http://10.0.0.5/")).isInstanceOf(EndpointRejected.class);
    assertThatThrownBy(() -> check("https://169.254.169.254/")).isInstanceOf(EndpointRejected.class);
  }

  @Test
  void thePluginHttpHelperRefusesBeforeSendingAnything() {
    HttpRequest request = HttpRequest.newBuilder(URI.create("https://169.254.169.254/latest/meta-data/")).GET().build();
    assertThatThrownBy(() -> com.knowledgebridge.integrations.ApiHttp.send(request))
        .isInstanceOf(com.knowledgebridge.integrations.ProviderError.class).hasMessageContaining("rejected");
    assertThat(EndpointGuard.class).isNotNull();
  }
}
