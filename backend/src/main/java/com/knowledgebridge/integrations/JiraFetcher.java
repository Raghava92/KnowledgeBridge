package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Jira Cloud projects (sources are project keys such as SUP). Issues are listed with the enhanced JQL search
 * ({@code /rest/api/3/search/jql}, paged by {@code nextPageToken}); an issue's summary, description and comments are read
 * only when its {@code updated} time changed. Calls follow Atlassian's OAuth 2.0 (3LO) documentation, through
 * api.atlassian.com/ex/jira/{cloudId}, with the same app registration as Confluence. Not yet run against a live Jira site.
 */
@Component
public class JiraFetcher implements SourceFetcher {
  static final Pattern PROJECT = Pattern.compile("^[A-Z][A-Z0-9_]{0,9}$");
  static final int MAX_PAGES = 10;
  static final int LIMIT = 50;
  static final int MAX_COMMENTS = 50;

  private final ObjectMapper mapper;
  private final String api;

  public JiraFetcher(ObjectMapper mapper, @Value("${kb.atlassian.api-base:https://api.atlassian.com}") String api) {
    this.mapper = mapper;
    this.api = api.strip().replaceAll("/+$", "");
  }

  @Override
  public String provider() {
    return "jira";
  }

  @Override
  public boolean validSource(String source) {
    return PROJECT.matcher(source.strip()).matches();
  }

  @Override
  public String normalize(String source) {
    return source.strip().toUpperCase(java.util.Locale.ROOT);
  }

  @Override
  public String accountLabel(String token, JsonNode tokenResponse) {
    String name = AtlassianSites.resource(mapper, api, token, "jira").path("name").asText("");
    return name.isEmpty() ? null : name;
  }

  @Override
  public List<Item> list(String token, String project) {
    String base = api + "/ex/jira/" + ApiHttp.enc(AtlassianSites.resource(mapper, api, token, "jira").path("id").asText())
        + "/rest/api/3";
    String jql = "project = \"" + project + "\" ORDER BY updated DESC";
    List<Item> items = new ArrayList<>();
    String next = "";
    for (int page = 0; page < MAX_PAGES; page++) {
      JsonNode json = ApiHttp.getJson(mapper, base + "/search/jql?jql=" + ApiHttp.enc(jql) + "&fields=summary,updated&maxResults="
          + LIMIT + (next.isEmpty() ? "" : "&nextPageToken=" + ApiHttp.enc(next)), ApiHttp.bearer(token));
      for (JsonNode issue : json.path("issues")) {
        String id = issue.path("id").asText();
        String key = issue.path("key").asText(id);
        if (id.isEmpty()) continue;
        String url = base + "/issue/" + ApiHttp.enc(id) + "?fields=summary,description,comment,status,issuetype";
        items.add(new Item(id, key + " · " + issue.path("fields").path("summary").asText("Untitled"),
            "Synced from Jira project " + project, issue.path("fields").path("updated").asText("0"),
            () -> issueText(ApiHttp.getJson(mapper, url, ApiHttp.bearer(token)))));
      }
      next = json.path("isLast").asBoolean(true) ? "" : json.path("nextPageToken").asText("");
      if (next.isEmpty()) break;
    }
    return items;
  }

  /** Summary, type, status, description and comments as plain text. */
  static String issueText(JsonNode issue) {
    JsonNode fields = issue.path("fields");
    StringBuilder out = new StringBuilder();
    out.append(fields.path("summary").asText("")).append("\n\n");
    String type = fields.path("issuetype").path("name").asText("");
    String status = fields.path("status").path("name").asText("");
    if (!type.isEmpty() || !status.isEmpty()) out.append("Type: ").append(type).append(". Status: ").append(status).append(".\n\n");
    out.append(adf(fields.path("description"))).append('\n');
    int shown = 0;
    for (JsonNode comment : fields.path("comment").path("comments")) {
      if (shown++ >= MAX_COMMENTS) break;
      out.append("\nComment by ").append(comment.path("author").path("displayName").asText("someone")).append(": ")
          .append(adf(comment.path("body"))).append('\n');
    }
    return out.toString().strip();
  }

  /** Atlassian Document Format to plain text: text nodes in order, a line break after each block. */
  static String adf(JsonNode node) {
    if (node == null || node.isMissingNode() || node.isNull()) return "";
    if (node.isTextual()) return node.asText();
    StringBuilder out = new StringBuilder();
    if ("text".equals(node.path("type").asText())) out.append(node.path("text").asText(""));
    if ("hardBreak".equals(node.path("type").asText())) out.append('\n');
    for (JsonNode child : node.path("content")) out.append(adf(child));
    String type = node.path("type").asText("");
    if (type.equals("paragraph") || type.equals("heading") || type.equals("listItem") || type.equals("codeBlock")) out.append('\n');
    return out.toString();
  }

  @Override
  public java.util.Set<String> hosts(String source) {
    return java.util.Set.of(SourceFetcher.hostOf(api));
  }
}
