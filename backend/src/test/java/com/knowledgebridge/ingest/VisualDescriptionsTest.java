package com.knowledgebridge.ingest;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class VisualDescriptionsTest {
  @Test
  void requestsSubjectsAndRelationshipsFromTheLocalModel() throws Exception {
    var mapper = new ObjectMapper();
    var received = new AtomicReference<JsonNode>();
    var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/api/generate", exchange -> {
      try (exchange) {
        received.set(mapper.readTree(exchange.getRequestBody()));
        byte[] reply = "{\"response\":\"A cable connects the camera to the monitor.\"}".getBytes(StandardCharsets.UTF_8);
        exchange.sendResponseHeaders(200, reply.length);
        exchange.getResponseBody().write(reply);
      }
    });
    server.start();
    try {
      URI endpoint = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/api/generate");
      var vision = new VisualDescriptions(mapper, "local-model", endpoint);
      assertThat(vision.generate(new byte[] {1, 2, 3})).isEqualTo("A cable connects the camera to the monitor.");
      assertThat(received.get().path("images").get(0).asText()).isEqualTo("AQID");
      assertThat(received.get().path("prompt").asText()).contains("relationships");
      assertThat(new VisualDescriptions(mapper, "remote-model:cloud", endpoint).generate(new byte[] {1})).isEmpty();
    } finally {
      server.stop(0);
    }
  }
}
