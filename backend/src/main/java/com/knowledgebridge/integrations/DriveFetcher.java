package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ingest.ParseException;
import com.knowledgebridge.ingest.ParserRegistry;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Google Drive folders (sources are folder ids from the folder's URL, or {@code root}). Folders are walked three levels deep,
 * at most 300 files per source. Google Docs are exported as Markdown, Sheets as CSV (first sheet), Slides as plain text;
 * text, Markdown, CSV and JSON files are read as they are; PDF and DOCX files go through the same parsers as uploads. Calls
 * follow Google's Drive API v3 documentation (read 2026-10-21): files.list with a parents query, files.export, alt=media.
 * Audio and video files (Google Meet saves recordings in the organiser's "Meet Recordings" folder) are downloaded to a
 * temporary file and transcribed on this server; WebVTT and SubRip transcripts are read as timed transcripts.
 */
@Component
public class DriveFetcher implements SourceFetcher {
  static final Pattern FOLDER = Pattern.compile("^(root|[A-Za-z0-9_-]{10,100})$");
  static final int MAX_DEPTH = 3;
  static final int MAX_FILES = 300;
  static final long MAX_MEDIA_BYTES = 5L * 1024 * 1024;
  static final String FOLDER_TYPE = "application/vnd.google-apps.folder";
  static final String DOC = "application/vnd.google-apps.document";
  static final String SHEET = "application/vnd.google-apps.spreadsheet";
  static final String SLIDES = "application/vnd.google-apps.presentation";
  static final String DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  static final Set<String> PLAIN = Set.of("text/plain", "text/markdown", "text/csv", "application/json");

  /** Google Meet recordings and other audio or video files up to this size are downloaded and transcribed locally. */
  static final long MAX_RECORDING_BYTES = 2L * 1024 * 1024 * 1024;

  private final ObjectMapper mapper;
  private final String api;
  private final com.knowledgebridge.media.MediaService media;

  public DriveFetcher(ObjectMapper mapper, @Value("${kb.google.api-base:https://www.googleapis.com}") String api,
      com.knowledgebridge.media.MediaService media) {
    this.mapper = mapper;
    this.media = media;
    this.api = api.strip().replaceAll("/+$", "");
  }

  @Override
  public String provider() {
    return "drive";
  }

  @Override
  public boolean validSource(String source) {
    return FOLDER.matcher(source.strip()).matches();
  }

  @Override
  public String accountLabel(String token, JsonNode tokenResponse) {
    JsonNode user = ApiHttp.getJson(mapper, api + "/drive/v3/about?fields=" + ApiHttp.enc("user(displayName,emailAddress)"), ApiHttp.bearer(token)).path("user");
    String email = user.path("emailAddress").asText("");
    return email.isEmpty() ? user.path("displayName").asText(null) : email;
  }

  @Override
  public List<Item> list(String token, String folder) {
    List<Item> items = new ArrayList<>();
    record Pending(String id, int depth) {}
    Deque<Pending> queue = new ArrayDeque<>(List.of(new Pending(folder, 0)));
    while (!queue.isEmpty() && items.size() < MAX_FILES) {
      Pending current = queue.poll();
      String pageToken = "";
      do {
        String query = "'" + current.id() + "' in parents and trashed = false";
        JsonNode json = ApiHttp.getJson(mapper, api + "/drive/v3/files?q=" + ApiHttp.enc(query)
            + "&fields=" + ApiHttp.enc("nextPageToken,files(id,name,mimeType,modifiedTime,md5Checksum,size)")
            + "&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true"
            + (pageToken.isEmpty() ? "" : "&pageToken=" + ApiHttp.enc(pageToken)), ApiHttp.bearer(token));
        for (JsonNode file : json.path("files")) {
          String mime = file.path("mimeType").asText();
          String id = file.path("id").asText();
          if (FOLDER_TYPE.equals(mime)) {
            if (current.depth() < MAX_DEPTH) queue.add(new Pending(id, current.depth() + 1));
            continue;
          }
          if (items.size() >= MAX_FILES || id.isEmpty()) continue;
          Item item = item(token, folder, file, mime, id);
          if (item != null) items.add(item);
        }
        pageToken = json.path("nextPageToken").asText("");
      } while (!pageToken.isEmpty() && items.size() < MAX_FILES);
    }
    return items;
  }

  private Item item(String token, String folder, JsonNode file, String mime, String id) {
    String name = file.path("name").asText("Untitled");
    String version = file.path("modifiedTime").asText("") + ":" + file.path("md5Checksum").asText("");
    String description = "Synced from Google Drive folder " + folder;
    String base = api + "/drive/v3/files/" + ApiHttp.enc(id);
    String export = switch (mime) {
      case DOC -> "text/markdown";
      case SHEET -> "text/csv";
      case SLIDES -> "text/plain";
      default -> null;
    };
    if (export != null) {
      return new Item(id, name, description, version, () -> new String(
          ApiHttp.getBytes(base + "/export?mimeType=" + ApiHttp.enc(export), ApiHttp.bearer(token)), StandardCharsets.UTF_8));
    }
    long bytes = file.path("size").asLong(0);
    String download = base + "?alt=media&supportsAllDrives=true";
    if (com.knowledgebridge.media.MediaTypes.isMediaMime(mime) || com.knowledgebridge.media.MediaTypes.kindFor(name).isPresent()) {
      if (bytes <= 0 || bytes > MAX_RECORDING_BYTES) return null;
      return new Item(id, name, description + " (recording, transcribed on this server)", version, () -> media.transcribeRemote(name,
          path -> ApiHttp.download(download, ApiHttp.bearer(token), path, MAX_RECORDING_BYTES)));
    }
    if (com.knowledgebridge.media.MediaTypes.isCaption(name) || "text/vtt".equals(mime)) {
      if (bytes <= 0 || bytes > MAX_MEDIA_BYTES) return null;
      return new Item(id, name, description + " (transcript)", version, () -> {
        try {
          return new com.knowledgebridge.media.CaptionParser().parse(ApiHttp.getBytes(download, ApiHttp.bearer(token)));
        } catch (ParseException e) {
          return "";
        }
      });
    }
    boolean plain = PLAIN.contains(mime);
    boolean pdf = "application/pdf".equals(mime);
    boolean docx = DOCX.equals(mime);
    long size = file.path("size").asLong(0);
    if (!(plain || pdf || docx) || size <= 0 || size > MAX_MEDIA_BYTES) return null;
    return new Item(id, name, description, version, () -> {
      byte[] data = ApiHttp.getBytes(base + "?alt=media&supportsAllDrives=true", ApiHttp.bearer(token));
      if (plain) return new String(data, StandardCharsets.UTF_8);
      try {
        return ParserRegistry.parserFor(pdf ? "pdf" : "docx").parse(data);
      } catch (ParseException e) {
        return ""; // an unreadable file is skipped, not a failure of the whole folder
      }
    });
  }

  @Override
  public java.util.Set<String> hosts(String source) {
    return java.util.Set.of(SourceFetcher.hostOf(api));
  }
}
