package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.knowledge.ContentHashes;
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
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** Signed-in devices (list, revoke), the recent-password check for sensitive admin actions, and duplicate documents. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = "kb.security.step-up=true")
class DevicesStepUpDuplicatesIT {
  private static final String JSON = "application/json";
  /** Made fresh for every run, so no password is written in the source. */
  private static final String SECRET = UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired ContentHashes hashes;
  @Autowired com.knowledgebridge.knowledge.DuplicateService duplicates;
  @Autowired com.knowledgebridge.ops.JobLock jobs;
  @MockitoBean GbrainIndex index;

  long adminId;
  long aliceId;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    adminId = user("admin@test.local", "Admin", "ADMIN");
    aliceId = user("alice@test.local", "Alice", "USER");
  }

  private long user(String email, String name, String role) {
    return jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r) RETURNING id")
        .param("u", email).param("n", name).param("p", encoder.encode(SECRET)).param("r", role).query(Long.class).single();
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType(JSON)
        .content("{\"email\":\"" + email + "\",\"password\":\"" + SECRET + "\"}")).andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private ResultActions stepUp(MockHttpSession session, String password) throws Exception {
    return mvc.perform(post("/api/session/step-up").session(session).with(csrf()).contentType(JSON).content("{\"password\":\"" + password + "\"}"));
  }

  private JsonNode json(ResultActions r) throws Exception {
    return mapper.readTree(r.andReturn().getResponse().getContentAsString());
  }

  // ---- devices ---------------------------------------------------------------------------------------------------

  @Test
  void eachSignInIsListedAndTheCurrentOneIsMarked() throws Exception {
    MockHttpSession laptop = login("alice@test.local");
    MockHttpSession phone = login("alice@test.local");
    mvc.perform(get("/api/session").session(laptop)); // the first request gives each session its row
    mvc.perform(get("/api/session").session(phone));
    JsonNode list = json(mvc.perform(get("/api/session/devices").session(laptop)));
    assertThat(list).hasSize(2);
    assertThat(list.findValues("current").stream().filter(JsonNode::asBoolean).count()).isEqualTo(1);
    assertThat(list.get(0).has("userAgent")).isTrue();
  }

  @Test
  void endingAnotherDeviceSignsItOutAtOnceAndKeepsThisOne() throws Exception {
    MockHttpSession laptop = login("alice@test.local");
    MockHttpSession phone = login("alice@test.local");
    mvc.perform(get("/api/session").session(laptop));
    mvc.perform(get("/api/session").session(phone));
    String phoneId = null;
    for (JsonNode d : json(mvc.perform(get("/api/session/devices").session(phone)))) if (d.path("current").asBoolean()) phoneId = d.path("id").asText();
    mvc.perform(delete("/api/session/devices/" + phoneId).session(laptop).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/knowledge").session(phone)).andExpect(status().isUnauthorized());
    mvc.perform(get("/api/session/devices").session(laptop)).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'session.revoke'").query(Long.class).single()).isEqualTo(1L);
  }

  @Test
  void theCurrentDeviceCannotBeRevokedAndAnotherPersonsCannotBeEnded() throws Exception {
    MockHttpSession alice = login("alice@test.local");
    MockHttpSession admin = login("admin@test.local");
    mvc.perform(get("/api/session").session(alice));
    mvc.perform(get("/api/session").session(admin));
    String own = json(mvc.perform(get("/api/session/devices").session(alice))).get(0).path("id").asText();
    String adminsId = json(mvc.perform(get("/api/session/devices").session(admin))).get(0).path("id").asText();
    mvc.perform(delete("/api/session/devices/" + own).session(alice).with(csrf())).andExpect(status().isBadRequest());
    mvc.perform(delete("/api/session/devices/" + adminsId).session(alice).with(csrf())).andExpect(status().isNotFound());
    mvc.perform(get("/api/knowledge").session(admin)).andExpect(status().isOk());
  }

  @Test
  void signOutEverywhereElseEndsEveryOtherSession() throws Exception {
    MockHttpSession a = login("alice@test.local");
    MockHttpSession b = login("alice@test.local");
    MockHttpSession c = login("alice@test.local");
    for (MockHttpSession s : new MockHttpSession[] {a, b, c}) mvc.perform(get("/api/session").session(s));
    mvc.perform(post("/api/session/devices/revoke-others").session(a).with(csrf())).andExpect(status().isOk()).andExpect(jsonPath("$.ended").value(2));
    mvc.perform(get("/api/knowledge").session(b)).andExpect(status().isUnauthorized());
    mvc.perform(get("/api/knowledge").session(c)).andExpect(status().isUnauthorized());
    mvc.perform(get("/api/knowledge").session(a)).andExpect(status().isOk());
  }

  // ---- step-up ---------------------------------------------------------------------------------------------------

  @Test
  void aSensitiveAdminActionAsksForThePasswordOnceThenWorksForAWhile() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    jdbc.sql("INSERT INTO access_groups(id, name) VALUES ('tg-step', 'Step')").update();
    mvc.perform(delete("/api/admin/groups/tg-step").param("confirm", "tg-step").session(admin).with(csrf()))
        .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("step-up-required"));
    mvc.perform(get("/api/session/step-up").session(admin)).andExpect(jsonPath("$.active").value(false));

    stepUp(admin, "not-the-password").andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("current-password-incorrect"));
    mvc.perform(delete("/api/admin/groups/tg-step").param("confirm", "tg-step").session(admin).with(csrf())).andExpect(status().isForbidden());

    stepUp(admin, SECRET).andExpect(status().isOk()).andExpect(jsonPath("$.active").value(true));
    mvc.perform(get("/api/session/step-up").session(admin)).andExpect(jsonPath("$.active").value(true));
    mvc.perform(delete("/api/admin/groups/tg-step").param("confirm", "tg-step").session(admin).with(csrf())).andExpect(status().isNoContent());
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action IN ('step-up', 'step-up.rejected')").query(Long.class).single()).isEqualTo(2L);
  }

  @Test
  void confirmingIdentityThroughTheSecurityFlowAlsoUnlocksSensitiveActions() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    jdbc.sql("INSERT INTO access_groups(id, name) VALUES ('tg-flow', 'Flow')").update();
    mvc.perform(delete("/api/admin/groups/tg-flow").param("confirm", "tg-flow").session(admin).with(csrf()))
        .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("step-up-required"));
    var started = mapper.readTree(mvc.perform(post("/api/security/begin").session(admin).with(csrf()).contentType(JSON)
        .content("{\"action\":\"confirm-identity\"}")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    assertThat(started.path("step").asText()).isEqualTo("password");
    String flow = started.path("flowId").asText();
    mvc.perform(post("/api/security/flows/" + flow + "/advance").session(admin).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"password\",\"value\":\"not-the-password\"}")).andExpect(status().is4xxClientError());
    mvc.perform(get("/api/session/step-up").session(admin)).andExpect(jsonPath("$.active").value(false));
    mvc.perform(post("/api/security/flows/" + flow + "/advance").session(admin).with(csrf()).contentType(JSON)
        .content("{\"kind\":\"password\",\"value\":\"" + SECRET + "\"}")).andExpect(status().isOk()).andExpect(jsonPath("$.step").value("complete"));
    mvc.perform(get("/api/session/step-up").session(admin)).andExpect(jsonPath("$.active").value(true));
    mvc.perform(delete("/api/admin/groups/tg-flow").param("confirm", "tg-flow").session(admin).with(csrf())).andExpect(status().isNoContent());
  }

  @Test
  void theCheckBelongsToOneSessionAndWrongPasswordsLockLikeSignIn() throws Exception {
    MockHttpSession first = login("admin@test.local");
    MockHttpSession second = login("admin@test.local");
    stepUp(first, SECRET).andExpect(status().isOk());
    mvc.perform(get("/api/session/step-up").session(second)).andExpect(jsonPath("$.active").value(false));
    for (int i = 0; i < 12; i++) stepUp(second, "not-the-password");
    stepUp(second, SECRET).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("locked"));
  }

  // ---- duplicates ------------------------------------------------------------------------------------------------

  private UUID doc(String title, String text) {
    UUID id = UUID.randomUUID();
    jdbc.sql("INSERT INTO documents(id, group_id, title, type, markdown, status, owner_id) VALUES (:i, 'kb-all', :t, 'note', :m, 'completed', :o)")
        .param("i", id).param("t", title).param("m", text).param("o", adminId).update();
    hashes.record(id, text);
    return id;
  }

  private String firstHash(MockHttpSession admin) throws Exception {
    return json(mvc.perform(get("/api/admin/duplicates").session(admin))).path("clusters").get(0).path("hash").asText();
  }

  @Test
  void sameTextWithDifferentSpacingIsOneDuplicateGroupAndOtherTextIsNot() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    doc("Refunds A", "Refund policy:\n\nWithin 30 days.");
    doc("Refunds B", "refund POLICY: within 30 days.");
    doc("Shipping", "Shipping takes five days.");
    JsonNode body = json(mvc.perform(get("/api/admin/duplicates").session(admin)));
    assertThat(body.path("count").asInt()).isEqualTo(1);
    assertThat(body.path("clusters").get(0).path("items")).hasSize(2);
    mvc.perform(get("/api/admin/duplicates").session(login("alice@test.local"))).andExpect(status().isForbidden());
  }

  @Test
  void keepingOneMovesTheOthersToTrashAndNothingIsDeleted() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    UUID keep = doc("Keep me", "Same words here");
    UUID other = doc("Other copy", "same   words here");
    mvc.perform(post("/api/admin/duplicates/keep").session(admin).with(csrf()).contentType(JSON)
        .content("{\"hash\":\"" + firstHash(admin) + "\",\"keepId\":\"" + keep + "\"}")).andExpect(status().isOk()).andExpect(jsonPath("$.trashed").value(1));
    assertThat(jdbc.sql("SELECT deleted_at IS NOT NULL FROM documents WHERE id = :i").param("i", other).query(Boolean.class).single()).isTrue();
    assertThat(jdbc.sql("SELECT deleted_at IS NULL FROM documents WHERE id = :i").param("i", keep).query(Boolean.class).single()).isTrue();
    mvc.perform(get("/api/admin/duplicates").session(admin)).andExpect(jsonPath("$.count").value(0));
  }

  @Test
  void keepingADocumentThatIsNotInTheGroupIsRefused() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    doc("A", "same text");
    doc("B", "same text");
    UUID stranger = doc("C", "different text");
    mvc.perform(post("/api/admin/duplicates/keep").session(admin).with(csrf()).contentType(JSON)
        .content("{\"hash\":\"" + firstHash(admin) + "\",\"keepId\":\"" + stranger + "\"}")).andExpect(status().isNotFound());
    assertThat(jdbc.sql("SELECT count(*) FROM documents WHERE deleted_at IS NULL").query(Long.class).single()).isEqualTo(3L);
  }

  @Test
  void ignoringAGroupHidesItWithoutChangingAnyDocument() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    doc("A", "same text");
    doc("B", "same text");
    mvc.perform(post("/api/admin/duplicates/ignore").session(admin).with(csrf()).contentType(JSON).content("{\"hash\":\"" + firstHash(admin) + "\"}")).andExpect(status().isOk());
    mvc.perform(get("/api/admin/duplicates").session(admin)).andExpect(jsonPath("$.count").value(0));
    assertThat(jdbc.sql("SELECT count(*) FROM documents WHERE deleted_at IS NULL").query(Long.class).single()).isEqualTo(2L);
  }

  private static String article(long seed, int words) {
    java.util.Random random = new java.util.Random(seed);
    String[] vocabulary = ("refund policy employees leave annual senior junior invoice payment vendor contract laptop onboarding access "
        + "network database failover alarm incident runbook support carrier shipping orders approval manager request timeout").split(" ");
    StringBuilder out = new StringBuilder();
    for (int i = 0; i < words; i++) out.append(vocabulary[random.nextInt(vocabulary.length)]).append(random.nextInt(40)).append(' ');
    return out.toString().strip();
  }

  private static String edited(String text) {
    String[] words = text.split(" ");
    words[30] = "amended";
    words[150] = "revised";
    return String.join(" ", words);
  }

  @Test
  void nearlyTheSameLongTextsArePairedWithAScoreAndCanBeComparedKeptOrIgnored() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String base = article(5, 220);
    UUID older = doc("Policy v1", base);
    UUID newer = doc("Policy v2", edited(base));
    doc("Unrelated", article(99, 220));
    JsonNode body = json(mvc.perform(get("/api/admin/duplicates").session(admin)));
    assertThat(body.path("clusters")).isEmpty();
    assertThat(body.path("similar")).hasSize(1);
    assertThat(body.path("similar").get(0).path("similarity").asDouble()).isGreaterThan(0.9).isLessThan(1.0);
    assertThat(body.path("count").asInt()).isEqualTo(1);

    JsonNode compare = json(mvc.perform(get("/api/admin/duplicates/compare").param("first", older.toString()).param("second", newer.toString()).session(admin)));
    assertThat(compare.path("first").path("text").asText()).isEqualTo(base);
    assertThat(compare.path("second").path("text").asText()).contains("amended");

    mvc.perform(post("/api/admin/duplicates/ignore-pair").session(admin).with(csrf()).contentType(JSON)
        .content("{\"first\":\"" + newer + "\",\"second\":\"" + older + "\"}")).andExpect(status().isOk());
    mvc.perform(get("/api/admin/duplicates").session(admin)).andExpect(jsonPath("$.similar.length()").value(0));
    assertThat(jdbc.sql("SELECT count(*) FROM documents WHERE deleted_at IS NULL").query(Long.class).single()).isEqualTo(3L);
  }

  @Test
  void keepingOneOfAPairMovesTheOtherToTrash() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String base = article(6, 220);
    UUID keep = doc("Keep", base);
    UUID other = doc("Other", edited(base));
    mvc.perform(post("/api/admin/duplicates/keep-pair").session(admin).with(csrf()).contentType(JSON)
        .content("{\"keepId\":\"" + keep + "\",\"otherId\":\"" + other + "\"}")).andExpect(status().isOk());
    assertThat(jdbc.sql("SELECT deleted_at IS NOT NULL FROM documents WHERE id = :i").param("i", other).query(Boolean.class).single()).isTrue();
    assertThat(jdbc.sql("SELECT deleted_at IS NULL FROM documents WHERE id = :i").param("i", keep).query(Boolean.class).single()).isTrue();
    mvc.perform(post("/api/admin/duplicates/keep-pair").session(admin).with(csrf()).contentType(JSON)
        .content("{\"keepId\":\"" + keep + "\",\"otherId\":\"" + UUID.randomUUID() + "\"}")).andExpect(status().isNotFound());
  }

  @Test
  void aCheckBeforeSavingFindsTheSameTextAndNearlyTheSameTextButNotUnrelatedText() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String base = article(7, 220);
    doc("Stored", base);
    JsonNode same = json(mvc.perform(post("/api/admin/duplicates/check").session(admin).with(csrf()).contentType(JSON)
        .content(mapper.writeValueAsString(java.util.Map.of("text", base.toUpperCase())))));
    assertThat(same.path("matches")).hasSize(1);
    assertThat(same.path("matches").get(0).path("similarity").asDouble()).isEqualTo(1.0);
    JsonNode near = json(mvc.perform(post("/api/admin/duplicates/check").session(admin).with(csrf()).contentType(JSON)
        .content(mapper.writeValueAsString(java.util.Map.of("text", edited(base))))));
    assertThat(near.path("matches")).hasSize(1);
    assertThat(near.path("matches").get(0).path("similarity").asDouble()).isBetween(0.9, 1.0);
    JsonNode none = json(mvc.perform(post("/api/admin/duplicates/check").session(admin).with(csrf()).contentType(JSON)
        .content(mapper.writeValueAsString(java.util.Map.of("text", article(100, 220))))));
    assertThat(none.path("matches")).isEmpty();
  }

  @Test
  void aCheckOnAFileReadsItLikeIngestionWould() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String base = article(8, 220);
    doc("Stored", base);
    var file = new org.springframework.mock.web.MockMultipartFile("file", "copy.txt", "text/plain", base.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart("/api/admin/duplicates/check-file").file(file).session(admin).with(csrf()))
        .andExpect(status().isOk()).andExpect(jsonPath("$.matches.length()").value(1));
    var program = new org.springframework.mock.web.MockMultipartFile("file", "tool.txt", "text/plain", new byte[] {'M', 'Z', 1, 2, 3, 4});
    mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart("/api/admin/duplicates/check-file").file(program).session(admin).with(csrf()))
        .andExpect(status().isOk()).andExpect(jsonPath("$.matches.length()").value(0)).andExpect(jsonPath("$.unreadable").value("unsafe_file"));
  }

  @Test
  void documentsInTrashOrWithoutComparableTextAreNeverOffered() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    UUID gone = doc("Gone", "same text");
    doc("Here", "same text");
    jdbc.sql("UPDATE documents SET deleted_at = now() WHERE id = :i").param("i", gone).update();
    doc("Empty one", "---");
    doc("Empty two", "***");
    mvc.perform(get("/api/admin/duplicates").session(admin)).andExpect(jsonPath("$.count").value(0));
  }

  @Test
  void theScheduledCleanUpKeepsTheOldestCopyOfEachGroupAndLeavesTheRestRestorable() {
    UUID oldest = doc("First copy", "Holiday rota for December");
    UUID newer = doc("Second copy", "holiday ROTA for december");
    doc("Different", "Parking rules");
    jdbc.sql("UPDATE documents SET created_at = now() - interval '1 day' WHERE id = :i").param("i", oldest).update();

    assertThat(duplicates.keepOldestOfEachCopyGroup()).isEqualTo(1);
    assertThat(jdbc.sql("SELECT deleted_at IS NULL FROM documents WHERE id = :i").param("i", oldest).query(Boolean.class).single())
        .isTrue();
    assertThat(jdbc.sql("SELECT deleted_at IS NOT NULL FROM documents WHERE id = :i").param("i", newer).query(Boolean.class).single())
        .isTrue();
    assertThat(jdbc.sql("SELECT count(*) FROM audit_log WHERE action = 'duplicates.auto-keep' AND actor_id IS NULL")
        .query(Long.class).single()).isEqualTo(1);
  }

  @Test
  void aJobRunsOnceWhileItsLeaseIsHeldAndRecordsItsLastResult() throws Exception {
    java.util.concurrent.atomic.AtomicReference<java.util.Optional<String>> inner = new java.util.concurrent.atomic.AtomicReference<>();
    java.util.Optional<String> outer = jobs.runExclusive("test-job", java.time.Duration.ofMinutes(5), () -> {
      inner.set(jobs.runExclusive("test-job", java.time.Duration.ofMinutes(5), () -> "second"));
      return "first";
    });

    assertThat(outer).contains("first");
    assertThat(inner.get()).isEmpty();
    assertThat(jobs.runs()).anySatisfy(run -> {
      assertThat(run.job()).isEqualTo("test-job");
      assertThat(run.result()).isEqualTo("first");
      assertThat(run.running()).isFalse();
    });
    MockHttpSession admin = login("admin@test.local");
    doc("Copy one", "Same text");
    doc("Copy two", "same text");
    mvc.perform(post("/api/admin/maintenance/duplicates/run").session(admin).with(csrf()))
        .andExpect(status().isOk()).andExpect(jsonPath("$.result").value("found 1 group(s) of exact copies (report only)"));
    mvc.perform(get("/api/admin/maintenance").session(admin)).andExpect(jsonPath("$.duplicatesMode").value("report"));
    mvc.perform(post("/api/admin/maintenance/nothing/run").session(admin).with(csrf())).andExpect(status().isBadRequest());
    mvc.perform(get("/api/admin/maintenance").session(login("alice@test.local"))).andExpect(status().isForbidden());
  }
}
