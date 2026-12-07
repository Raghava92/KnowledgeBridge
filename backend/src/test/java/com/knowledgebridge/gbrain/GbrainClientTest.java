package com.knowledgebridge.gbrain;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

class GbrainClientTest {
  private final ObjectMapper mapper = new ObjectMapper();
  private final GbrainClient client = new GbrainClient(null, null, mapper);

  private String rpc(String chunk) throws Exception {
    String rows = mapper.writeValueAsString(java.util.List.of(java.util.Map.of("slug", "doc", "chunk_text", chunk)));
    return mapper.writeValueAsString(java.util.Map.of("jsonrpc", "2.0", "id", 1,
        "result", java.util.Map.of("content", java.util.List.of(java.util.Map.of("type", "text", "text", rows)))));
  }

  @Test
  void passageTextContainingDataColonIsNotMistakenForAnEventStreamLine() throws Exception {
    String chunk = "- Crossref DOI metadata: https://www.crossref.org\ndata: not an event";
    JsonNode plain = client.unwrap(rpc(chunk));
    assertThat(plain.path(0).path("chunk_text").asText()).isEqualTo(chunk);

    JsonNode streamed = client.unwrap("event: message\ndata: " + rpc(chunk) + "\n\n");
    assertThat(streamed.path(0).path("chunk_text").asText()).isEqualTo(chunk);
  }
}
