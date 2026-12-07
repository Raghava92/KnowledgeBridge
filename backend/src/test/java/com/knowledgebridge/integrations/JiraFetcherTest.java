package com.knowledgebridge.integrations;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** JiraFetcher against a local stand-in for api.atlassian.com (paged JQL search, ADF description, comments). */
class JiraFetcherTest {
  private HttpServer server;
  private String base;
  private final List<String> asked = new ArrayList<>();

  private static void reply(HttpExchange exchange, String json) throws IOException {
    byte[] body = json.getBytes(StandardCharsets.UTF_8);
    exchange.getResponseHeaders().add("Content-Type", "application/json");
    exchange.sendResponseHeaders(200, body.length);
    exchange.getResponseBody().write(body);
    exchange.close();
  }

  @BeforeEach
  void start() throws IOException {
    server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/oauth/token/accessible-resources", exchange -> reply(exchange,
        "[{\"id\":\"conf-site\",\"name\":\"Wiki\",\"scopes\":[\"read:confluence-content.all\"]},"
            + "{\"id\":\"c1\",\"name\":\"Example Jira\",\"scopes\":[\"read:jira-work\"]}]"));
    server.createContext("/ex/jira/c1/rest/api/3/search/jql", exchange -> {
      String query = exchange.getRequestURI().getRawQuery();
      asked.add(query);
      if (!query.contains("nextPageToken")) {
        reply(exchange, "{\"issues\":[{\"id\":\"10001\",\"key\":\"SUP-1\",\"fields\":{\"summary\":\"Login fails\","
            + "\"updated\":\"2026-12-01T10:00:00.000+0000\"}}],\"nextPageToken\":\"p2\",\"isLast\":false}");
      } else {
        reply(exchange, "{\"issues\":[{\"id\":\"10002\",\"key\":\"SUP-2\",\"fields\":{\"summary\":\"Add dark mode\","
            + "\"updated\":\"2026-12-02T10:00:00.000+0000\"}}],\"isLast\":true}");
      }
    });
    server.createContext("/ex/jira/c1/rest/api/3/issue/10001", exchange -> reply(exchange,
        "{\"fields\":{\"summary\":\"Login fails\",\"issuetype\":{\"name\":\"Bug\"},\"status\":{\"name\":\"In Progress\"},"
            + "\"description\":{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"content\":[{\"type\":\"text\","
            + "\"text\":\"Users see error 500\"},{\"type\":\"hardBreak\"},{\"type\":\"text\",\"text\":\"after the update.\"}]}]},"
            + "\"comment\":{\"comments\":[{\"author\":{\"displayName\":\"Sam Rivera\"},\"body\":{\"type\":\"doc\",\"content\":"
            + "[{\"type\":\"paragraph\",\"content\":[{\"type\":\"text\",\"text\":\"Fixed in 2.4.1\"}]}]}}]}}}"));
    server.start();
    base = "http://127.0.0.1:" + server.getAddress().getPort();
    com.knowledgebridge.ai.EndpointGuard.allowLoopback(true);
  }

  @AfterEach
  void stop() {
    com.knowledgebridge.ai.EndpointGuard.allowLoopback(false);
    server.stop(0);
  }

  @Test
  void issuesOfAProjectArePagedAndTheirTextIsReadOnlyWhenAsked() {
    JiraFetcher jira = new JiraFetcher(new ObjectMapper(), base);

    List<SourceFetcher.Item> items = jira.list("token", "SUP");

    assertThat(items).extracting(SourceFetcher.Item::title).containsExactly("SUP-1 · Login fails", "SUP-2 · Add dark mode");
    assertThat(items.get(0).version()).isEqualTo("2026-12-01T10:00:00.000+0000");
    assertThat(asked).hasSize(2);
    assertThat(asked.get(1)).contains("nextPageToken=p2");
    assertThat(items.get(0).text().get()).startsWith("Login fails").contains("Type: Bug. Status: In Progress.")
        .contains("Users see error 500\nafter the update.").contains("Comment by Sam Rivera: Fixed in 2.4.1");
    assertThat(jira.accountLabel("token", null)).isEqualTo("Example Jira");
  }

  @Test
  void onlyProjectKeysAreAcceptedAsSources() {
    JiraFetcher jira = new JiraFetcher(new ObjectMapper(), base);
    assertThat(jira.validSource("SUP")).isTrue();
    assertThat(jira.normalize(" sup ")).isEqualTo("SUP");
    assertThat(jira.validSource("project = SUP OR 1=1")).isFalse();
    assertThat(jira.validSource("../x")).isFalse();
    assertThat(jira.hosts("SUP")).containsExactly("127.0.0.1");
  }
}
