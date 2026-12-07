package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ingest.ParseException;
import com.knowledgebridge.ingest.ParserRegistry;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * OneDrive and SharePoint document folders through Microsoft Graph, with the person's own Microsoft sign-in (delegated
 * Files.Read.All). A source is {@code root}, a folder path in the person's OneDrive ("Documents/Policies"), or
 * {@code site:<host>:/sites/<name>} for a SharePoint site's document library ("site:contoso.sharepoint.com:/sites/HR").
 * Folders are walked three levels deep, at most 300 files per source. Word, PDF, text, Markdown, CSV and JSON files are
 * read through the same parsers as uploads; audio and video are transcribed on this server. Calls follow the Graph v1.0
 * documentation for driveItem list-children and get-content (read 2026-12-01): content answers with a redirect to a
 * short-lived download URL, which is fetched without the Authorization header.
 */
@Component
public class OneDriveFetcher implements SourceFetcher {
  static final Pattern SITE = Pattern.compile("^site:([A-Za-z0-9.-]+\\.sharepoint\\.com):(/sites/[A-Za-z0-9 _.-]{1,120})$");
  static final Pattern PATH = Pattern.compile("^[^\\\\:*?\"<>|]{1,400}$");
  static final int MAX_DEPTH = 3;
  static final int MAX_FILES = 300;
  static final long MAX_DOCUMENT_BYTES = 20L * 1024 * 1024;
  static final long MAX_RECORDING_BYTES = 2L * 1024 * 1024 * 1024;

  private final ObjectMapper mapper;
  private final String graph;
  private final com.knowledgebridge.media.MediaService media;

  /** {@code graph} is overridable for tests. */
  public OneDriveFetcher(ObjectMapper mapper, @Value("${kb.microsoft.graph-base:https://graph.microsoft.com/v1.0}") String graph,
      com.knowledgebridge.media.MediaService media) {
    this.mapper = mapper;
    this.media = media;
    this.graph = graph.strip().replaceAll("/+$", "");
  }

  @Override
  public String provider() {
    return "onedrive";
  }

  @Override
  public boolean validSource(String source) {
    String value = normalize(source);
    if (value.equals("root") || SITE.matcher(value).matches()) return true;
    if (!PATH.matcher(value).matches()) return false;
    for (String part : value.split("/")) if (part.isBlank() || part.equals("..") || part.equals(".")) return false;
    return true;
  }

  @Override
  public String normalize(String source) {
    String value = source.strip();
    return value.startsWith("site:") ? value : value.replace('\\', '/').replaceAll("^/+|/+$", "");
  }

  @Override
  public String accountLabel(String token, JsonNode tokenResponse) {
    JsonNode me = ApiHttp.getJson(mapper, graph + "/me", ApiHttp.bearer(token));
    String mail = me.path("mail").asText("");
    return mail.isEmpty() ? me.path("userPrincipalName").asText(null) : mail;
  }

  /** The Graph URL listing the children of the source's top folder. */
  String rootChildren(String token, String source) {
    String value = normalize(source);
    var site = SITE.matcher(value);
    if (site.matches()) {
      JsonNode found = ApiHttp.getJson(mapper, graph + "/sites/" + site.group(1) + ":" + encodePath(site.group(2)), ApiHttp.bearer(token));
      String id = found.path("id").asText("");
      if (id.isEmpty()) throw new ProviderError("not-found");
      return graph + "/sites/" + ApiHttp.enc(id) + "/drive/root/children";
    }
    if (value.equals("root")) return graph + "/me/drive/root/children";
    return graph + "/me/drive/root:/" + encodePath(value) + ":/children";
  }

  private static String encodePath(String path) {
    List<String> parts = new ArrayList<>();
    for (String part : path.split("/")) if (!part.isEmpty()) parts.add(ApiHttp.enc(part).replace("+", "%20"));
    return (path.startsWith("/") ? "/" : "") + String.join("/", parts);
  }

  @Override
  public List<Item> list(String token, String source) {
    List<Item> items = new ArrayList<>();
    record Pending(String url, int depth) {}
    Deque<Pending> queue = new ArrayDeque<>(List.of(new Pending(rootChildren(token, source), 0)));
    String select = "?$top=200&$select=" + ApiHttp.enc("id,name,size,file,folder,eTag,lastModifiedDateTime,parentReference");
    while (!queue.isEmpty() && items.size() < MAX_FILES) {
      Pending current = queue.poll();
      String url = current.url() + select;
      while (url != null && items.size() < MAX_FILES) {
        JsonNode json = ApiHttp.getJson(mapper, url, ApiHttp.bearer(token));
        for (JsonNode entry : json.path("value")) {
          String id = entry.path("id").asText("");
          if (id.isEmpty() || id.length() > 300) continue;
          String drive = entry.path("parentReference").path("driveId").asText("");
          String base = graph + (drive.isEmpty() ? "/me/drive" : "/drives/" + ApiHttp.enc(drive)) + "/items/" + ApiHttp.enc(id);
          if (entry.has("folder")) {
            if (current.depth() < MAX_DEPTH) queue.add(new Pending(base + "/children", current.depth() + 1));
            continue;
          }
          if (items.size() >= MAX_FILES || !entry.has("file")) continue;
          Item item = item(token, source, entry, id, base + "/content");
          if (item != null) items.add(item);
        }
        String next = json.path("@odata.nextLink").asText("");
        url = next.isEmpty() || !next.startsWith(graph + "/") ? null : next;
      }
    }
    return items;
  }

  private Item item(String token, String source, JsonNode entry, String id, String content) {
    String name = entry.path("name").asText("Untitled");
    String lower = name.toLowerCase(Locale.ROOT);
    long size = entry.path("size").asLong(0);
    String version = entry.path("eTag").asText(entry.path("lastModifiedDateTime").asText(""));
    String description = "Synced from OneDrive " + (source.equals("root") ? "(all files)" : source);
    if (size <= 0) return null;
    if (com.knowledgebridge.media.MediaTypes.kindFor(name).isPresent()) {
      if (size > MAX_RECORDING_BYTES) return null;
      return new Item(id, name, description + " (recording, transcribed on this server)", version,
          () -> media.transcribeRemote(name, path -> ApiHttp.download(content, ApiHttp.bearer(token), path, MAX_RECORDING_BYTES)));
    }
    String type = lower.endsWith(".pdf") ? "pdf" : lower.endsWith(".docx") ? "docx"
        : lower.matches(".*\\.(txt|md|markdown|csv|json)$") ? "text" : null;
    if (type == null || size > MAX_DOCUMENT_BYTES) return null;
    return new Item(id, name, description, version, () -> {
      byte[] data = fetch(content, token);
      if (type.equals("text")) return new String(data, StandardCharsets.UTF_8);
      try {
        return ParserRegistry.parserFor(type).parse(data);
      } catch (ParseException e) {
        return ""; // an unreadable file is skipped, not a failure of the whole folder
      }
    });
  }

  /** Downloads one document through the content redirect into a temporary file and returns its bytes. */
  private static byte[] fetch(String content, String token) {
    Path temp = null;
    try {
      temp = Files.createTempFile("kb-onedrive-", ".bin");
      ApiHttp.download(content, ApiHttp.bearer(token), temp, MAX_DOCUMENT_BYTES);
      return Files.readAllBytes(temp);
    } catch (IOException e) {
      throw new ProviderError("unavailable");
    } finally {
      if (temp != null) {
        try {
          Files.deleteIfExists(temp);
        } catch (IOException ignored) {
          // the system's temporary folder is cleaned eventually
        }
      }
    }
  }

  @Override
  public java.util.Set<String> hosts(String source) {
    return java.util.Set.of(SourceFetcher.hostOf(graph));
  }
}
