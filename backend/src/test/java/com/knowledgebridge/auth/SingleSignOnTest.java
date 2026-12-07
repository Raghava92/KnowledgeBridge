package com.knowledgebridge.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import com.knowledgebridge.access.Rejected;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import org.junit.jupiter.api.Test;

class SingleSignOnTest {
  private static final String TENANT = "0f3c2a1b-9d8e-4c7b-a6f5-e4d3c2b1a090";
  private final ObjectMapper mapper = new ObjectMapper();
  private final SingleSignOn sso = new SingleSignOn(null, mapper, null, null, null, null, null, "https://kb.example.org/");

  private ObjectNode claims(String iss, String aud, String nonce) {
    return mapper.createObjectNode().put("iss", iss).put("aud", aud).put("nonce", nonce)
        .put("exp", Instant.now().getEpochSecond() + 300);
  }

  @Test
  void acceptsOnlyAVerifiedAddressFromTheRightIssuerAudienceAndNonce() {
    SingleSignOn.Endpoints google = SingleSignOn.endpoints("google", "");
    ObjectNode good = claims("https://accounts.google.com", "client-1", "n1").put("email", "Ana@Example.org").put("email_verified", true);
    assertThat(sso.verifiedEmail("google", good, google, "client-1", "", "n1")).isEqualTo("ana@example.org");
    assertThatThrownBy(() -> sso.verifiedEmail("google", good, google, "client-2", "", "n1")).isInstanceOf(Rejected.class);
    assertThatThrownBy(() -> sso.verifiedEmail("google", good, google, "client-1", "", "other")).isInstanceOf(Rejected.class);
    ObjectNode unverified = good.deepCopy().put("email_verified", false);
    assertThatThrownBy(() -> sso.verifiedEmail("google", unverified, google, "client-1", "", "n1"))
        .isInstanceOf(Rejected.class).hasMessage("unverified-email");
    ObjectNode expired = good.deepCopy().put("exp", Instant.now().getEpochSecond() - 600);
    assertThatThrownBy(() -> sso.verifiedEmail("google", expired, google, "client-1", "", "n1")).isInstanceOf(Rejected.class);
    ObjectNode forged = good.deepCopy().put("iss", "https://evil.example");
    assertThatThrownBy(() -> sso.verifiedEmail("google", forged, google, "client-1", "", "n1")).isInstanceOf(Rejected.class);
  }

  @Test
  void microsoftIsLimitedToTheConfiguredDirectory() {
    SingleSignOn.Endpoints ms = SingleSignOn.endpoints("microsoft", TENANT);
    ObjectNode inTenant = claims("https://login.microsoftonline.com/" + TENANT + "/v2.0", "app", "n").put("tid", TENANT)
        .put("preferred_username", "lee@example.org");
    assertThat(sso.verifiedEmail("microsoft", inTenant, ms, "app", TENANT, "n")).isEqualTo("lee@example.org");
    ObjectNode otherTenant = inTenant.deepCopy().put("tid", "11111111-2222-3333-4444-555555555555");
    assertThatThrownBy(() -> sso.verifiedEmail("microsoft", otherTenant, ms, "app", TENANT, "n")).isInstanceOf(Rejected.class);
  }

  @Test
  void readsTheIdTokenPayloadAndRejectsAnythingElse() {
    String payload = Base64.getUrlEncoder().withoutPadding().encodeToString("{\"sub\":\"1\"}".getBytes(StandardCharsets.UTF_8));
    JsonNode token = mapper.createObjectNode().put("id_token", "h." + payload + ".s");
    assertThat(sso.idToken(token).path("sub").asText()).isEqualTo("1");
    assertThatThrownBy(() -> sso.idToken(mapper.createObjectNode().put("id_token", "nope"))).isInstanceOf(Rejected.class);
    assertThat(sso.redirectUri("okta")).isEqualTo("https://kb.example.org/api/security/sso/okta/callback");
  }
}
