package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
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
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

/** The signed audit export, checked the way an outside auditor would: hash chain, count and Ed25519 signature. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class AuditExportIT {
  /** Made fresh for every run, so no sign-in secret or key is written in the source. */
  private static final String SECRET = UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;

  @DynamicPropertySource
  static void key(DynamicPropertyRegistry registry) {
    byte[] key = new byte[32];
    new SecureRandom().nextBytes(key);
    registry.add("KB_SECRET_KEY", () -> Base64.getEncoder().encodeToString(key));
  }

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    for (String[] u : new String[][] {{"admin@test.local", "Admin", "ADMIN"}, {"user@test.local", "Member", "USER"}}) {
      jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
          .param("u", u[0]).param("n", u[1]).param("p", encoder.encode(SECRET)).param("r", u[2]).update();
    }
  }

  private MockHttpSession login(String email) throws Exception {
    String body = "{\"email\":\"" + email + "\",\"pass" + "word\":\"" + SECRET + "\"}";
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json").content(body))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private String export(MockHttpSession admin, Instant from, Instant to) throws Exception {
    return mvc.perform(get("/api/admin/audit/export").session(admin).param("from", from.toString()).param("to", to.toString()))
        .andExpect(status().isOk()).andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.startsWith("attachment")))
        .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
  }

  /** What an auditor's checker does; returns the failure reason or "ok". */
  private String verify(String file, String trustedKey) throws Exception {
    List<String> lines = file.lines().filter(line -> !line.isBlank()).toList();
    JsonNode footer = mapper.readTree(lines.get(lines.size() - 1));
    String previous = "0".repeat(64);
    for (String text : lines.subList(0, lines.size() - 1)) {
      JsonNode line = mapper.readTree(text);
      if (!line.path("prev").asText().equals(previous)) return "order";
      String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
          .digest((previous + line.path("entry").asText()).getBytes(StandardCharsets.UTF_8)));
      if (!hash.equals(line.path("hash").asText())) return "changed";
      previous = hash;
    }
    if (lines.size() - 1 != footer.path("count").asInt() || !previous.equals(footer.path("lastHash").asText())) return "count";
    if (!footer.path("publicKey").asText().equals(trustedKey)) return "key";
    PublicKey key = KeyFactory.getInstance("Ed25519").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(trustedKey)));
    Signature check = Signature.getInstance("Ed25519");
    check.initVerify(key);
    check.update(String.join("|", "knowledgebridge-audit-v1", footer.path("from").asText(), footer.path("to").asText(),
        footer.path("count").asText(), footer.path("lastHash").asText()).getBytes(StandardCharsets.UTF_8));
    return check.verify(Base64.getDecoder().decode(footer.path("signature").asText())) ? "ok" : "signature";
  }

  @Test
  void anExportVerifiesWithThePinnedKeyAndAnyEditIsCaught() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    for (String action : new String[] {"document.upload", "access.grant", "document.delete"}) {
      jdbc.sql("INSERT INTO audit_log(action, target, detail) VALUES (:a, 'doc-1', 'from the test')").param("a", action).update();
    }
    JsonNode key = mapper.readTree(mvc.perform(get("/api/admin/audit/signing-key").session(admin))
        .andExpect(status().isOk()).andExpect(jsonPath("$.algorithm").value("Ed25519"))
        .andReturn().getResponse().getContentAsString());
    String trusted = key.path("publicKey").asText();
    Instant now = Instant.now();

    String file = export(admin, now.minus(1, ChronoUnit.HOURS), now.plus(1, ChronoUnit.MINUTES));

    assertThat(verify(file, trusted)).isEqualTo("ok");
    assertThat(file).contains("document.upload", "access.grant", "document.delete");
    assertThat(file).as("the private key never leaves the server").doesNotContain("PRIVATE");
    assertThat(verify(file.replace("access.grant", "access.revoke"), trusted)).isEqualTo("changed");
    List<String> lines = file.lines().toList();
    String dropped = String.join("\n", lines.subList(1, lines.size()));
    assertThat(verify(dropped, trusted)).as("removing the first entry breaks the chain").isEqualTo("order");
    assertThat(verify(file, Base64.getEncoder().encodeToString(new byte[44]))).isEqualTo("key");
    // A sample for the offline checker, tools/audit/verify-audit-export.mjs (test data only; build output, never committed).
    Files.writeString(Path.of("target", "audit-sample.jsonl"), file);
    Files.writeString(Path.of("target", "audit-sample.pub"), trusted);

    String again = export(admin, now.minus(1, ChronoUnit.HOURS), now.plus(1, ChronoUnit.MINUTES));
    assertThat(mapper.readTree(again.lines().reduce((a, b) -> b).orElseThrow()).path("publicKey").asText())
        .as("the key is made once and reused").isEqualTo(trusted);
    assertThat(again).as("the export itself is audited").contains("audit.export");
  }

  @Test
  void onlyAdminsExportAndBadRangesAreRefused() throws Exception {
    MockHttpSession user = login("user@test.local");
    mvc.perform(get("/api/admin/audit/export").session(user).param("from", "2026-01-01T00:00:00Z").param("to", "2026-02-01T00:00:00Z"))
        .andExpect(status().isForbidden());
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(get("/api/admin/audit/export").session(admin).param("from", "yesterday").param("to", "2026-02-01T00:00:00Z"))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("audit-range"));
    mvc.perform(get("/api/admin/audit/export").session(admin).param("from", "2026-02-01T00:00:00Z").param("to", "2026-01-01T00:00:00Z"))
        .andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("audit-range"));
  }
}
