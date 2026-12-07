package com.knowledgebridge.ai;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.knowledgebridge.ai.EndpointGuard.EndpointRejected;
import org.junit.jupiter.api.Test;

class EndpointGuardTest {
  private static void rejects(String endpoint, String hosting) {
    assertThatThrownBy(() -> EndpointGuard.check(endpoint, hosting)).as(endpoint).isInstanceOf(EndpointRejected.class);
  }

  @Test
  void apiHostingNeedsHttps() {
    rejects("http://8.8.8.8/v1", "api");
    rejects("ftp://8.8.8.8", "api");
  }

  @Test
  void apiHostingRejectsNonPublicAddresses() {
    for (String host : new String[] {"127.0.0.1", "localhost", "10.1.2.3", "172.16.0.5", "192.168.1.1", "169.254.169.254",
        "100.64.0.1", "0.0.0.0", "[::1]", "[fd00::1]", "[fe80::1]", "[::ffff:127.0.0.1]", "[::ffff:10.0.0.1]"}) {
      rejects("https://" + host + "/v1", "api");
    }
  }

  @Test
  void apiHostingAcceptsAPublicAddressAndNormalizesTheTrailingSlash() {
    assertThat(EndpointGuard.check("https://8.8.8.8/v1/", "api")).isEqualTo("https://8.8.8.8/v1");
  }

  @Test
  void credentialsQueriesAndFragmentsAreRejected() {
    rejects("https://user:pass@8.8.8.8/v1", "api");
    rejects("https://8.8.8.8/v1?key=secret", "api");
    rejects("https://8.8.8.8/v1#frag", "api");
  }

  @Test
  void localHostingIsLoopbackOnly() {
    assertThat(EndpointGuard.check("http://127.0.0.1:11434", "local")).isEqualTo("http://127.0.0.1:11434");
    assertThat(EndpointGuard.check("http://localhost:11434/v1", "local")).isEqualTo("http://localhost:11434/v1");
    rejects("http://10.0.0.5:11434", "local");
    rejects("http://8.8.8.8", "local");
    rejects("file:///etc/passwd", "local");
  }

  @Test
  void garbageIsRejected() {
    rejects("", "api");
    rejects(null, "api");
    rejects("not a url", "api");
    rejects("https://", "api");
  }
}
