package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.auth.UserRepository;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.media.LocalTranscriber;
import com.knowledgebridge.media.TranscriptMarkdown.Segment;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Recordings end to end with a fake speech engine (upload, background transcription, timestamped transcript, indexing,
 * status, range playback, duplicates, retry) and the MCP server (token auth, tools, permission-scoped search).
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {"kb.media.dir=target/test-media", "kb.mcp.server-enabled=true", "KB_PUBLIC_URL=http://localhost:5173"})
class MediaAndMcpIT {
  private static final String PASSWORD = UUID.randomUUID().toString();

  @Autowired MockMvc mvc;
  @Autowired JdbcClient jdbc;
  @Autowired PasswordEncoder encoder;
  @Autowired UserRepository users;
  @Autowired ObjectMapper mapper;
  @MockitoBean GbrainIndex index;
  @MockitoBean LocalTranscriber transcriber;

  @BeforeEach
  void seed() {
    TestDb.clean(jdbc);
    for (String[] u : new String[][] {{"admin@test.local", "ADMIN"}, {"user@test.local", "USER"}}) {
      jdbc.sql("INSERT INTO users(username, display_name, password_hash, role) VALUES (:u, :u, :p, :r)")
          .param("u", u[0]).param("p", encoder.encode(PASSWORD)).param("r", u[1]).update();
    }
    when(transcriber.engine()).thenReturn("fake");
    when(transcriber.transcribe(any(), any(), any(), any(), any())).thenAnswer(call -> {
      java.util.function.IntConsumer progress = call.getArgument(2);
      progress.accept(0);
      progress.accept(50);
      return new LocalTranscriber.Result(List.of(new Segment(1, 4, null, "Welcome to the planning call."),
          new Segment(65, 70, null, "The database migration finishes on Friday.")), "en", 90, "fake");
    });
  }

  private MockHttpSession login(String email) throws Exception {
    return (MockHttpSession) mvc.perform(post("/api/session/login").with(csrf()).contentType("application/json")
            .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}"))
        .andExpect(status().isOk()).andReturn().getRequest().getSession(false);
  }

  private String upload(MockHttpSession admin, String name, byte[] data) throws Exception {
    String body = mvc.perform(multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", name, "video/mp4", data))
        .param("title", "Planning call").session(admin).with(csrf())).andExpect(status().isCreated()).andReturn().getResponse()
        .getContentAsString();
    return mapper.readTree(body).path("id").asText();
  }

  private JsonNode json(MockHttpSession session, String url) throws Exception {
    return mapper.readTree(mvc.perform(get(url).session(session)).andReturn().getResponse().getContentAsString());
  }

  @Test
  void recordingIsTranscribedWithTimestampsIndexedAndPlayable() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    byte[] video = new byte[4096];
    new java.util.Random(7).nextBytes(video);
    String id = upload(admin, "planning.mp4", video);
    await().atMost(Duration.ofSeconds(15)).until(() -> json(admin, "/api/knowledge/" + id).path("status").asText().equals("completed"));

    JsonNode item = json(admin, "/api/knowledge/" + id);
    assertThat(item.path("type").asText()).isEqualTo("video");
    assertThat(item.path("content").asText()).contains("_Transcript of a video recording, 0:01:30, language en._")
        .contains("[00:00:01] Welcome to the planning call.").contains("[00:01:05] The database migration finishes on Friday.");
    verify(index).putPage(eq("kb-all"), eq(id), any(String.class), any(UUID.class));

    JsonNode status = json(admin, "/api/knowledge/" + id + "/media/status");
    assertThat(status.path("phase").asText()).isEqualTo("transcribed");
    assertThat(status.path("durationSeconds").asInt()).isEqualTo(90);
    assertThat(status.path("playable").asBoolean()).isTrue();
    assertThat(json(admin, "/api/knowledge/media").has(id)).isTrue();

    MockHttpSession user = login("user@test.local");
    mvc.perform(get("/api/knowledge/" + id + "/media").session(user).header("Range", "bytes=0-99"))
        .andExpect(status().isPartialContent()).andExpect(header().string("Content-Type", "video/mp4"))
        .andExpect(header().string("Content-Range", "bytes 0-99/4096"));

    mvc.perform(multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", "again.mp4", "video/mp4", video))
        .session(admin).with(csrf())).andExpect(status().isBadRequest()).andExpect(jsonPath("$.reason").value("duplicate_media"));
    mvc.perform(post("/api/knowledge/" + id + "/media/retry").session(admin).with(csrf())).andExpect(status().isBadRequest());
    mvc.perform(post("/api/knowledge/" + id + "/media/cancel").session(user).with(csrf())).andExpect(status().isForbidden());
  }

  @Test
  void failedTranscriptionShowsTheReasonAndCanBeRetried() throws Exception {
    org.mockito.Mockito.doThrow(new com.knowledgebridge.media.BoundedProcess.Failed("engine_missing", "x"))
        .when(transcriber).transcribe(any(), any(), any(), any(), any());
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "memo.mp4", "different bytes".getBytes());
    await().atMost(Duration.ofSeconds(15)).until(() -> json(admin, "/api/knowledge/" + id).path("status").asText().equals("failed"));
    assertThat(json(admin, "/api/knowledge/" + id + "/media/status").path("errorCode").asText()).isEqualTo("engine_missing");
    org.mockito.Mockito.doReturn(new LocalTranscriber.Result(List.of(new Segment(0, 2, null, "Now it works.")), "en", 2, "fake"))
        .when(transcriber).transcribe(any(), any(), any(), any(), any());
    mvc.perform(post("/api/knowledge/" + id + "/retry").session(admin).with(csrf())).andExpect(status().isOk());
    await().atMost(Duration.ofSeconds(15)).until(() -> json(admin, "/api/knowledge/" + id).path("status").asText().equals("completed"));
  }

  @Test
  void uploadedTeamsTranscriptIsReadWithoutTranscribing() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String vtt = "WEBVTT\n\n00:00:03.000 --> 00:00:05.000\n<v Ana>Budget approved.</v>\n";
    String body = mvc.perform(multipart("/api/knowledge/workspace").file(new MockMultipartFile("file", "call.vtt", "text/vtt", vtt.getBytes()))
        .session(admin).with(csrf())).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
    String id = mapper.readTree(body).path("id").asText();
    await().atMost(Duration.ofSeconds(10)).until(() -> json(admin, "/api/knowledge/" + id).path("status").asText().equals("completed"));
    assertThat(json(admin, "/api/knowledge/" + id).path("content").asText()).isEqualTo("[00:00:03] **Ana:** Budget approved.");
  }

  private JsonNode rpc(String token, String method, String params) throws Exception {
    var request = post("/mcp").contentType("application/json").accept("application/json, text/event-stream")
        .content("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"" + method + "\",\"params\":" + params + "}");
    if (token != null) request.header("Authorization", "Bearer " + token);
    return mapper.readTree(mvc.perform(request).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
  }

  @Test
  void mcpServerSearchesWithTheTokenOwnersPermissions() throws Exception {
    MockHttpSession admin = login("admin@test.local");
    String id = upload(admin, "planning.mp4", "mcp bytes".getBytes());
    await().atMost(Duration.ofSeconds(15)).until(() -> json(admin, "/api/knowledge/" + id).path("status").asText().equals("completed"));
    when(index.query(anyString(), anyString(), anyInt())).thenReturn(List.of(
        new Passage("kb-all", GbrainIndex.slug(id), 1, "[00:01:05] The database migration finishes on Friday.", 0.9)));

    MockHttpSession user = login("user@test.local");
    String created = mvc.perform(post("/api/me/tokens").session(user).with(csrf()).contentType("application/json")
        .content("{\"name\":\"assistant\",\"days\":30}")).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
    String token = mapper.readTree(created).path("secret").asText();
    assertThat(token).startsWith("kbp_");
    assertThat(jdbc.sql("SELECT count(*) FROM api_tokens WHERE token_hash = :t").param("t", token).query(Long.class).single()).isZero();

    mvc.perform(post("/mcp").contentType("application/json").content("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}"))
        .andExpect(status().isUnauthorized());
    mvc.perform(post("/mcp").header("Authorization", "Bearer " + token).header("Origin", "https://evil.example")
        .contentType("application/json").content("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}")).andExpect(status().isForbidden());

    JsonNode init = rpc(token, "initialize", "{\"protocolVersion\":\"2025-06-18\",\"capabilities\":{},\"clientInfo\":{\"name\":\"t\",\"version\":\"1\"}}");
    assertThat(init.path("result").path("protocolVersion").asText()).isEqualTo("2025-06-18");
    assertThat(rpc(token, "tools/list", "{}").path("result").path("tools")).extracting(t -> t.path("name").asText())
        .containsExactly("search_knowledge", "get_item", "ask_question", "list_folders");
    JsonNode search = rpc(token, "tools/call", "{\"name\":\"search_knowledge\",\"arguments\":{\"query\":\"when does the migration finish\"}}");
    assertThat(search.path("result").path("content").path(0).path("text").asText()).contains("Planning call").contains("[00:01:05]");
    JsonNode item = rpc(token, "tools/call", "{\"name\":\"get_item\",\"arguments\":{\"id\":\"" + id + "\"}}");
    assertThat(item.path("result").path("content").path(0).path("text").asText()).contains("finishes on Friday");

    jdbc.sql("UPDATE documents SET group_id = 'kb-eng' WHERE id = :i").param("i", UUID.fromString(id)).update();
    JsonNode hidden = rpc(token, "tools/call", "{\"name\":\"get_item\",\"arguments\":{\"id\":\"" + id + "\"}}");
    assertThat(hidden.path("result").path("isError").asBoolean()).isTrue();
    assertThat(rpc(token, "nope", "{}").path("error").path("code").asInt()).isEqualTo(-32601);

    long tokenId = mapper.readTree(created).path("token").path("id").asLong();
    mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete("/api/me/tokens/" + tokenId).session(user).with(csrf()))
        .andExpect(status().isNoContent());
    mvc.perform(post("/mcp").header("Authorization", "Bearer " + token).contentType("application/json")
        .content("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}")).andExpect(status().isUnauthorized());
  }
}
