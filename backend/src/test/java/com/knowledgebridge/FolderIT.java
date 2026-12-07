package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.knowledge.FolderService;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Knowledge folders: admins organise items, members see only folders holding what they may read, search reads the path. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class FolderIT {
  private static final String SECRET = UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired ObjectMapper mapper;
  @Autowired FolderService folders;
  @MockitoBean GbrainIndex index;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    insert("admin@test.local", "Admin", "ADMIN");
    insert("user@test.local", "Member", "USER");
  }

  private void insert(String email, String name, String role) {
    jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u,:n,:p,:r)")
        .param("u", email).param("n", name).param("p", encoder.encode(SECRET)).param("r", role).update();
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"" + email + "\",\"password\":\"" + SECRET + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private JsonNode json(String body) throws Exception {
    return mapper.readTree(body);
  }

  private String folder(MockHttpSession admin, String name, String parentId) throws Exception {
    String body = "{\"name\":\"" + name + "\"" + (parentId == null ? "" : ",\"parentId\":\"" + parentId + "\"") + "}";
    return json(mvc.perform(post("/api/knowledge/folders").session(admin).with(csrf()).contentType("application/json")
        .content(body)).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText();
  }

  private String upload(MockHttpSession admin, String name, String text, String folderId) throws Exception {
    var request = multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", name, "text/plain", text.getBytes()));
    if (folderId != null) request.param("folder", folderId);
    return json(mvc.perform(request.session(admin).with(csrf())).andExpect(status().isCreated()).andReturn()
        .getResponse().getContentAsString()).get("id").asText();
  }

  @Test
  void adminsOrganiseFoldersAndMembersOnlyRead() throws Exception {
    var admin = login("admin@test.local");
    var member = login("user@test.local");
    String hr = folder(admin, "Human Resources", null);
    String policies = folder(admin, "Policies", hr);
    // Sibling names are unique regardless of case; a slash is never part of a name.
    mvc.perform(post("/api/knowledge/folders").session(admin).with(csrf()).contentType("application/json")
        .content("{\"name\":\"policies\",\"parentId\":\"" + hr + "\"}")).andExpect(status().isBadRequest());
    mvc.perform(post("/api/knowledge/folders").session(admin).with(csrf()).contentType("application/json")
        .content("{\"name\":\"a/b\"}")).andExpect(status().isBadRequest());
    // Members never change folders.
    mvc.perform(post("/api/knowledge/folders").session(member).with(csrf()).contentType("application/json")
        .content("{\"name\":\"Mine\"}")).andExpect(status().isForbidden());
    // A folder cannot move under its own subfolder.
    mvc.perform(put("/api/knowledge/folders/" + hr).session(admin).with(csrf()).contentType("application/json")
        .content("{\"name\":\"Human Resources\",\"parentId\":\"" + policies + "\"}")).andExpect(status().isBadRequest());

    // An empty folder is hidden from members; once it holds a readable item, it and its parents show.
    assertThat(json(mvc.perform(get("/api/knowledge/folders").session(member)).andReturn().getResponse().getContentAsString()))
        .isEmpty();
    String item = upload(admin, "travel.txt", "Hotels are capped at 180 euros per night.", policies);
    JsonNode seen = json(mvc.perform(get("/api/knowledge/folders").session(member)).andExpect(status().isOk()).andReturn()
        .getResponse().getContentAsString());
    assertThat(seen).hasSize(2);
    JsonNode leaf = seen.get(0).get("name").asText().equals("Policies") ? seen.get(0) : seen.get(1);
    assertThat(leaf.get("path").asText()).isEqualTo("Human Resources › Policies");
    assertThat(leaf.get("items").asInt()).isEqualTo(1);
    assertThat(json(mvc.perform(get("/api/knowledge/" + item).session(member)).andReturn().getResponse().getContentAsString())
        .get("folderId").asText()).isEqualTo(policies);

    // The folder path opens every index page of the item, so search can match on it.
    ArgumentCaptor<String> page = ArgumentCaptor.forClass(String.class);
    await().atMost(Duration.ofSeconds(10)).untilAsserted(() ->
        verify(index, atLeastOnce()).putPage(anyString(), eq(item), page.capture(), any()));
    assertThat(page.getValue()).startsWith("# Human Resources › Policies › travel");

    // Moving to the top level and deleting the folder both keep the item.
    mvc.perform(put("/api/knowledge/folders/items").session(admin).with(csrf()).contentType("application/json")
        .content("{\"ids\":[\"" + item + "\"],\"folderId\":null}")).andExpect(status().isOk());
    mvc.perform(delete("/api/knowledge/folders/" + hr).session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(get("/api/knowledge/" + item).session(member)).andExpect(status().isOk());
    assertThat(folders.all()).isEmpty();
  }

  @Test
  void folderUploadsReuseTheSamePathAndQuestionsCanNameAFolder() throws Exception {
    var admin = login("admin@test.local");
    String first = json(mvc.perform(post("/api/knowledge/folders/path").session(admin).with(csrf()).contentType("application/json")
        .content("{\"path\":\"Engineering/Runbooks\"}")).andExpect(status().isOk()).andReturn().getResponse()
        .getContentAsString()).get("id").asText();
    String again = json(mvc.perform(post("/api/knowledge/folders/path").session(admin).with(csrf()).contentType("application/json")
        .content("{\"path\":\"engineering/runbooks/\"}")).andExpect(status().isOk()).andReturn().getResponse()
        .getContentAsString()).get("id").asText();
    assertThat(again).isEqualTo(first);
    assertThat(folders.mentionedIn("Which runbooks cover failover?")).contains(UUID.fromString(first));
    assertThat(folders.mentionedIn("How do I fail over the database?")).isEmpty();
    // Short names only count next to the word "folder".
    String hr = folder(admin, "HR", null);
    assertThat(folders.mentionedIn("Who approves HR travel?")).isEmpty();
    assertThat(folders.mentionedIn("What is in the HR folder?")).containsExactly(UUID.fromString(hr));
  }

  @Test
  void mergingAFolderMovesEverythingIntoTheTargetAndCombinesSameNamedSubfolders() throws Exception {
    var admin = login("admin@test.local");
    String hr = folder(admin, "HR", null);
    String people = folder(admin, "People", null);
    String hrPolicies = folder(admin, "Policies", hr);
    String peoplePolicies = folder(admin, "Policies", people);
    String hrOnly = folder(admin, "Onboarding", hr);
    String leave = upload(admin, "leave.txt", "Annual leave is 20 days.", hr);
    String sick = upload(admin, "sick.txt", "Sick leave is separate.", hrPolicies);
    await().atMost(Duration.ofSeconds(10)).until(() -> jdbc.sql("SELECT count(*) FROM documents WHERE status = 'completed'")
        .query(Long.class).single() == 2);

    // A folder cannot be merged into itself or into one of its own subfolders.
    mvc.perform(post("/api/knowledge/folders/" + hr + "/merge").session(admin).with(csrf()).contentType("application/json")
        .content("{\"targetId\":\"" + hrPolicies + "\"}")).andExpect(status().isBadRequest());
    mvc.perform(post("/api/knowledge/folders/" + hr + "/merge").session(login("user@test.local")).with(csrf())
        .contentType("application/json").content("{\"targetId\":\"" + people + "\"}")).andExpect(status().isForbidden());

    mvc.perform(post("/api/knowledge/folders/" + hr + "/merge").session(admin).with(csrf()).contentType("application/json")
        .content("{\"targetId\":\"" + people + "\"}")).andExpect(status().isOk());
    assertThat(jdbc.sql("SELECT count(*) FROM knowledge_folders WHERE id IN (:a, :b)").param("a", UUID.fromString(hr))
        .param("b", UUID.fromString(hrPolicies)).query(Long.class).single()).isZero();
    assertThat(jdbc.sql("SELECT folder_id::text FROM documents WHERE id = :d").param("d", UUID.fromString(leave)).query(String.class).single())
        .isEqualTo(people);
    // "HR › Policies" joined the existing "People › Policies" instead of making a second one; "Onboarding" moved across.
    assertThat(jdbc.sql("SELECT folder_id::text FROM documents WHERE id = :d").param("d", UUID.fromString(sick)).query(String.class).single())
        .isEqualTo(peoplePolicies);
    assertThat(jdbc.sql("SELECT parent_id::text FROM knowledge_folders WHERE id = :f").param("f", UUID.fromString(hrOnly))
        .query(String.class).single()).isEqualTo(people);
  }

  @Test
  void deletingAFolderMovesItAndItsItemsToTrashAndRestoreBringsThemBack() throws Exception {
    var admin = login("admin@test.local");
    String projects = folder(admin, "Projects", null);
    String apollo = folder(admin, "Apollo", projects);
    String plan = upload(admin, "plan.txt", "Apollo launches in March.", apollo);
    String loose = upload(admin, "loose.txt", "Not in any folder.", null);

    mvc.perform(delete("/api/knowledge/folders/" + projects).session(admin).with(csrf())).andExpect(status().isNoContent());
    // The tree and the item inside are gone from Knowledge; the loose item stays.
    assertThat(json(mvc.perform(get("/api/knowledge/folders").session(admin)).andReturn().getResponse().getContentAsString())).isEmpty();
    mvc.perform(get("/api/knowledge/" + plan).session(admin)).andExpect(status().isNotFound());
    mvc.perform(get("/api/knowledge/" + loose).session(admin)).andExpect(status().isOk());
    JsonNode trash = json(mvc.perform(get("/api/trash").session(admin)).andReturn().getResponse().getContentAsString());
    assertThat(trash.get("folders")).hasSize(1);
    assertThat(trash.get("folders").get(0).get("name").asText()).isEqualTo("Projects");
    assertThat(trash.get("folders").get(0).get("folders").asInt()).isEqualTo(2);
    assertThat(trash.get("folders").get(0).get("items").asInt()).isEqualTo(1);
    // A new folder may take the name while the old one waits in Trash; the restored one is renamed.
    folder(admin, "Projects", null);

    mvc.perform(post("/api/trash/folders/" + projects + "/restore").session(admin).with(csrf())).andExpect(status().isNoContent());
    JsonNode back = json(mvc.perform(get("/api/knowledge/folders").session(admin)).andReturn().getResponse().getContentAsString());
    assertThat(back).hasSize(3);
    assertThat(back.findValuesAsString("name")).contains("Projects (restored)", "Apollo");
    assertThat(json(mvc.perform(get("/api/knowledge/" + plan).session(admin)).andExpect(status().isOk()).andReturn().getResponse()
        .getContentAsString()).get("folderId").asText()).isEqualTo(apollo);

    // Deleting again and emptying it from Trash removes the folder and its item for good.
    mvc.perform(delete("/api/knowledge/folders/" + projects).session(admin).with(csrf())).andExpect(status().isNoContent());
    mvc.perform(delete("/api/trash/folders/" + projects).session(admin).with(csrf())).andExpect(status().isNoContent());
    assertThat(json(mvc.perform(get("/api/trash").session(admin)).andReturn().getResponse().getContentAsString()).get("folders")).isEmpty();
    mvc.perform(post("/api/trash/" + plan + "/restore").session(admin).with(csrf())).andExpect(status().isNotFound());
  }

  @Test
  void aQuestionCanBeLimitedToAFolder() throws Exception {
    var member = login("user@test.local");
    mvc.perform(post("/api/query").session(member).with(csrf()).contentType("application/json")
        .content("{\"question\":\"q\",\"mode\":\"search\",\"folderId\":\"" + UUID.randomUUID() + "\"}"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void questionsTaggedWithSeveralFoldersOnlySearchThoseFolders() throws Exception {
    var admin = login("admin@test.local");
    String hr = folder(admin, "HR", null);
    String finance = folder(admin, "Finance", null);
    String legal = folder(admin, "Legal", null);
    String leave = upload(admin, "leave.txt", "Annual leave is 20 days.", hr);
    String budget = upload(admin, "budget.txt", "The travel budget is 5000 euros.", finance);
    String contract = upload(admin, "contract.txt", "Contracts renew every year.", legal);
    await().atMost(Duration.ofSeconds(10)).until(() -> jdbc.sql("SELECT count(*) FROM documents WHERE status = 'completed'")
        .query(Long.class).single() == 3);
    // GBrain returns all three; only the tagged folders may come back.
    org.mockito.Mockito.when(index.query(anyString(), anyString(), org.mockito.ArgumentMatchers.anyInt())).thenReturn(List.of(
        new com.knowledgebridge.gbrain.Passage("kb-all", com.knowledgebridge.gbrain.GbrainIndex.slug(contract), 1, "Contracts renew.", 0.9),
        new com.knowledgebridge.gbrain.Passage("kb-all", com.knowledgebridge.gbrain.GbrainIndex.slug(leave), 1, "Annual leave is 20 days.", 0.8),
        new com.knowledgebridge.gbrain.Passage("kb-all", com.knowledgebridge.gbrain.GbrainIndex.slug(budget), 1, "Travel budget.", 0.7)));
    String body = mvc.perform(post("/api/query").session(admin).with(csrf()).contentType("application/json")
        .content("{\"question\":\"what are the rules\",\"mode\":\"search\",\"entitySearch\":false,\"folderIds\":[\"" + hr + "\",\"" + finance + "\"]}"))
        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    assertThat(json(body).get("sources").findValuesAsString("id")).containsExactlyInAnyOrder(leave, budget);
    // Without tags everything readable is searched.
    String all = mvc.perform(post("/api/query").session(admin).with(csrf()).contentType("application/json")
        .content("{\"question\":\"what are the rules\",\"mode\":\"search\",\"entitySearch\":false}"))
        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    assertThat(json(all).get("sources").findValuesAsString("id")).contains(contract, leave, budget);
    // A malformed plugin name is refused.
    mvc.perform(post("/api/query").session(admin).with(csrf()).contentType("application/json")
        .content("{\"question\":\"q\",\"mode\":\"search\",\"sources\":[{\"provider\":\"Slack; DROP\"}]}"))
        .andExpect(status().isBadRequest());
  }

  private JsonNode keywords(MockHttpSession session, String question, String extra) throws Exception {
    String body = "{\"question\":" + new tools.jackson.databind.ObjectMapper().writeValueAsString(question)
        + ",\"mode\":\"search\",\"match\":\"keywords\"" + extra + "}";
    return json(mvc.perform(post("/api/query").session(session).with(csrf()).contentType("application/json").content(body))
        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("sources");
  }

  @Test
  void aPatternFindsExactCodesAndFiltersNarrowByTypeNameAndRecency() throws Exception {
    var admin = login("admin@test.local");
    String invoices = upload(admin, "invoices.txt", "Invoice INV-204518 is due in March. Invoice INV-77 is a draft.", null);
    String orders = upload(admin, "orders.md", "# Orders\n\nOrder ORD-1001 shipped. Order ORD-1002 is waiting.", null);
    await().atMost(Duration.ofSeconds(10)).until(() -> jdbc.sql("SELECT count(*) FROM documents WHERE status = 'completed'")
        .query(Long.class).single() == 2);
    org.mockito.Mockito.clearInvocations(index);

    // The Regex switch: a question that is one pattern is the pattern; the excerpt marks each match.
    JsonNode found = keywords(admin, "INV-\\d{6}", ",\"regex\":true");
    assertThat(found.findValuesAsString("id")).containsExactly(invoices);
    assertThat(found.get(0).get("excerpts").get(0).asText()).contains("⟦INV-204518⟧").doesNotContain("⟦INV-77⟧");
    // In a longer question the pattern-like word is the pattern; a plain question stays a word search.
    assertThat(keywords(admin, "which invoice is INV-\\d{6}?", ",\"regex\":true").findValuesAsString("id")).containsExactly(invoices);
    assertThat(keywords(admin, "order shipped", ",\"regex\":true").findValuesAsString("id")).containsExactly(orders);
    // re:"..." works without the switch, and is case-insensitive.
    assertThat(keywords(admin, "re:\"ord-100[12]\"", "").findValuesAsString("id")).containsExactly(orders);
    // type: and name: narrow any search; a type nothing has empties it.
    assertThat(keywords(admin, "re:\"ORD-\\d+\" type:md", "").findValuesAsString("id")).containsExactly(orders);
    assertThat(keywords(admin, "re:\"ORD-\\d+\" type:pdf", "")).isEmpty();
    assertThat(keywords(admin, "order name:invoices", "")).isEmpty();
    assertThat(keywords(admin, "invoice name:invoices modified:7d", "").findValuesAsString("id")).containsExactly(invoices);
    // Patterns that could run for a very long time, or that are not valid, are refused before they reach the database.
    for (String bad : new String[] {"(a+)+$", "(\\w*)*x", "(?=x)y", "(a)\\1", "[unclosed"}) {
      String body = "{\"question\":" + mapper.writeValueAsString(bad) + ",\"mode\":\"search\",\"regex\":true}";
      mvc.perform(post("/api/query").session(admin).with(csrf()).contentType("application/json").content(body))
          .andExpect(status().isBadRequest());
    }
    org.mockito.Mockito.verifyNoInteractions(index);
  }

  @Test
  void keywordSearchReturnsOnlyItemsHoldingEveryWordWithMarkedExcerpts() throws Exception {
    var admin = login("admin@test.local");
    String hr = folder(admin, "HR", null);
    String finance = folder(admin, "Finance", null);
    String leave = upload(admin, "leave.txt", "Annual leave is 20 working days. Sick leave is separate from annual holidays.", hr);
    String budget = upload(admin, "budget.txt", "The travel budget is 5000 euros per year for each team.", finance);
    String travel = upload(admin, "travel.txt", "Travel policy: book trains for trips under four hours.", finance);
    await().atMost(Duration.ofSeconds(10)).until(() -> jdbc.sql("SELECT count(*) FROM documents WHERE status = 'completed'")
        .query(Long.class).single() == 3);
    org.mockito.Mockito.clearInvocations(index);

    // Several words: only the item holding all of them, with the words it matched and a marked excerpt.
    JsonNode both = keywords(admin, "travel budget", "");
    assertThat(both.findValuesAsString("id")).containsExactly(budget);
    assertThat(both.get(0).get("matched").size()).isEqualTo(2);
    assertThat(both.get(0).get("terms").asInt()).isEqualTo(2);
    assertThat(both.get(0).get("path").asText()).isEqualTo("Finance");
    assertThat(both.get(0).get("excerpts").get(0).asText()).contains("⟦budget⟧");
    // Stemming: "budgets" finds "budget"; stop words alone match nothing.
    assertThat(keywords(admin, "budgets", "").findValuesAsString("id")).containsExactly(budget);
    assertThat(keywords(admin, "what is the", "")).isEmpty();
    // No item holds every word: the closest partial matches come back, each saying which words it holds.
    JsonNode partial = keywords(admin, "budget xylophone", "");
    assertThat(partial.findValuesAsString("id")).containsExactly(budget);
    assertThat(partial.get(0).get("matched").size()).isEqualTo(1);
    assertThat(partial.get(0).get("terms").asInt()).isEqualTo(2);
    // An exact phrase must appear as written; a word after a minus keeps its items out.
    assertThat(keywords(admin, "\"annual leave\"", "").findValuesAsString("id")).containsExactly(leave);
    assertThat(keywords(admin, "\"holidays annual\"", "")).isEmpty();
    assertThat(keywords(admin, "holidays annual", "").findValuesAsString("id")).containsExactly(leave);
    assertThat(keywords(admin, "travel -budget", "").findValuesAsString("id")).containsExactly(travel);
    // @ folders limit the search.
    assertThat(keywords(admin, "travel", ",\"folderIds\":[\"" + hr + "\"]")).isEmpty();
    // Keyword search never calls the meaning-based index.
    org.mockito.Mockito.verifyNoInteractions(index);
  }

  @Test
  void foldersCarryEntityTagsThatSteerTaggedQuestions() throws Exception {
    var admin = login("admin@test.local");
    String finance = folder(admin, "Finance", null);
    String legal = folder(admin, "Legal", null);
    mvc.perform(put("/api/knowledge/folders/" + finance).session(admin).with(csrf()).contentType("application/json")
        .content("{\"name\":\"Finance\",\"entities\":[{\"name\":\"Project Atlas\",\"kind\":\"project\",\"aliases\":[\"Atlas\"]}]}"))
        .andExpect(status().isOk());
    String budget = upload(admin, "budget.txt", "The travel budget is 5000 euros.", finance);
    String contract = upload(admin, "contract.txt", "Contracts renew every year.", legal);
    await().atMost(Duration.ofSeconds(10)).until(() -> jdbc.sql("SELECT count(*) FROM documents WHERE status = 'completed'")
        .query(Long.class).single() == 2);
    // The folder keeps its tags, and the # picker offers them.
    JsonNode listed = json(mvc.perform(get("/api/knowledge/folders").session(admin)).andReturn().getResponse().getContentAsString());
    assertThat(listed.findValuesAsString("name")).contains("Project Atlas");
    JsonNode choices = json(mvc.perform(get("/api/entities").session(admin)).andExpect(status().isOk())
        .andReturn().getResponse().getContentAsString());
    assertThat(choices.findValuesAsString("name")).containsExactly("Project Atlas");
    assertThat(choices.get(0).get("folders").asLong()).isEqualTo(1);
    // The question's words find only the contract; tagging #Atlas adds the item filed under the Atlas folder, whose
    // text never says "Atlas", without hiding the rest.
    org.mockito.Mockito.when(index.query(anyString(), anyString(), org.mockito.ArgumentMatchers.anyInt())).thenReturn(List.of(
        new com.knowledgebridge.gbrain.Passage("kb-all", com.knowledgebridge.gbrain.GbrainIndex.slug(contract), 1, "Contracts renew.", 0.9)));
    String plain = mvc.perform(post("/api/query").session(admin).with(csrf()).contentType("application/json")
        .content("{\"question\":\"when do contracts renew\",\"mode\":\"search\",\"entitySearch\":false}"))
        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    assertThat(json(plain).get("sources").findValuesAsString("id")).containsExactly(contract);
    String tagged = mvc.perform(post("/api/query").session(admin).with(csrf()).contentType("application/json")
        .content("{\"question\":\"when do contracts renew\",\"mode\":\"search\",\"entitySearch\":false,\"entities\":[\"Atlas\"]}"))
        .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    assertThat(json(tagged).get("sources").findValuesAsString("id")).containsExactlyInAnyOrder(budget, contract);
    // Folder tags are validated like item tags.
    mvc.perform(put("/api/knowledge/folders/" + legal).session(admin).with(csrf()).contentType("application/json")
        .content("{\"name\":\"Legal\",\"entities\":[{\"name\":\"X\",\"kind\":\"planet\"}]}"))
        .andExpect(status().isBadRequest());
  }
}
