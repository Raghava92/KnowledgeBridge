package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * GitHub repositories (sources are {@code organization/repository}). Markdown and text files up to 200 KB from the default
 * branch, at most 300 per repository. Calls follow GitHub's REST documentation (read 2026-10-21): Git trees for the
 * listing, the contents API with the raw media type for file text.
 */
@Component
public class GithubFetcher implements SourceFetcher {
  static final Pattern REPOSITORY = Pattern.compile("^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$");
  static final Set<String> EXTENSIONS = Set.of(".md", ".markdown", ".txt");
  static final long MAX_FILE_BYTES = 200_000;
  static final int MAX_FILES = 300;
  static final String API_VERSION = "2026-03-10";

  private final ObjectMapper mapper;
  private final String api;

  public GithubFetcher(ObjectMapper mapper, @Value("${kb.github.api-base:https://api.github.com}") String api) {
    this.mapper = mapper;
    this.api = api.strip().replaceAll("/+$", "");
  }

  @Override
  public String provider() {
    return "github";
  }

  @Override
  public boolean validSource(String source) {
    return REPOSITORY.matcher(source.strip()).matches();
  }

  private Map<String, String> headers(String token, String accept) {
    return Map.of("Authorization", "Bearer " + token, "Accept", accept, "X-GitHub-Api-Version", API_VERSION);
  }

  @Override
  public String accountLabel(String token, JsonNode tokenResponse) {
    return ApiHttp.getJson(mapper, api + "/user", headers(token, "application/vnd.github+json")).path("login").asText(null);
  }

  @Override
  public List<Item> list(String token, String repo) {
    String branch = ApiHttp.getJson(mapper, api + "/repos/" + repo, headers(token, "application/vnd.github+json")).path("default_branch").asText("");
    if (branch.isEmpty()) throw new ProviderError("rejected");
    JsonNode tree = ApiHttp.getJson(mapper, api + "/repos/" + repo + "/git/trees/" + ApiHttp.enc(branch) + "?recursive=1",
        headers(token, "application/vnd.github+json"));
    List<Item> items = new ArrayList<>();
    for (JsonNode node : tree.path("tree")) {
      if (!"blob".equals(node.path("type").asText()) || !wanted(node.path("path").asText(), node.path("size").asLong(0))) continue;
      if (items.size() >= MAX_FILES) break;
      String path = node.path("path").asText();
      String url = api + "/repos/" + repo + "/contents/" + pathEncoded(path) + "?ref=" + ApiHttp.enc(branch);
      items.add(new Item(path, repo + " · " + path, "Synced from GitHub: " + repo + "@" + branch, node.path("sha").asText(),
          () -> new String(ApiHttp.getBytes(url, headers(token, "application/vnd.github.raw+json")), StandardCharsets.UTF_8)));
    }
    return items;
  }

  /**
   * The commit at the head of the default branch (GET /repos/{owner}/{repo} for the branch, then GET
   * /repos/{owner}/{repo}/commits/{ref}): any change to the repository's files moves it.
   */
  @Override
  public String fingerprint(String token, String repo) {
    Map<String, String> json = headers(token, "application/vnd.github+json");
    String branch = ApiHttp.getJson(mapper, api + "/repos/" + repo, json).path("default_branch").asText("");
    if (branch.isEmpty()) return null;
    String sha = ApiHttp.getJson(mapper, api + "/repos/" + repo + "/commits/" + ApiHttp.enc(branch), json).path("sha").asText("");
    return sha.isEmpty() ? null : branch + "@" + sha;
  }

  static boolean wanted(String rawPath, long size) {
    String path = rawPath.toLowerCase(Locale.ROOT);
    if (size <= 0 || size > MAX_FILE_BYTES) return false;
    if (path.startsWith(".git/") || path.contains("/node_modules/") || path.startsWith("node_modules/")) return false;
    int dot = path.lastIndexOf('.');
    return dot >= 0 && EXTENSIONS.contains(path.substring(dot));
  }

  private static String pathEncoded(String path) {
    StringBuilder out = new StringBuilder();
    for (String segment : path.split("/")) {
      if (out.length() > 0) out.append('/');
      out.append(ApiHttp.enc(segment).replace("+", "%20"));
    }
    return out.toString();
  }

  @Override
  public java.util.Set<String> hosts(String source) {
    return java.util.Set.of(SourceFetcher.hostOf(api));
  }
}
