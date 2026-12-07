package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Microsoft Teams channels (sources are {@code Team name/Channel name}). One item per channel per day over the last N days
 * (default 30) from the channel's top-level messages; replies are not included. Calls follow Microsoft Graph documentation
 * (read 2026-10-21): /me/joinedTeams and /teams/{id}/channels to resolve names, /teams/{id}/channels/{id}/messages with
 * $top and @odata.nextLink paging (the list is ordered by last modification, newest first, and supports no filter). Reading
 * channel messages needs the delegated permission ChannelMessage.Read.All, which a tenant administrator must consent to.
 */
@Component
public class TeamsFetcher implements SourceFetcher {
  static final int MAX_PAGES = 20;

  /** Source form for the signed-in organiser's meeting recordings (OneDrive for Business folder "Recordings"). */
  static final String RECORDINGS = "recordings";
  /** Source form for every ended online meeting of the signed-in user in the history window, with transcript and summary. */
  static final String MEETINGS = "meetings";
  static final int MAX_MEETINGS = 100;
  /** Source form for one meeting's transcripts: {@code meeting:<join URL>}. */
  static final String MEETING = "meeting:";
  static final int MAX_RECORDINGS = 200;
  static final long MAX_RECORDING_BYTES = 2L * 1024 * 1024 * 1024;
  static final long MAX_TRANSCRIPT_BYTES = 5L * 1024 * 1024;

  private final ObjectMapper mapper;
  private final String graph;
  private final int days;
  private final com.knowledgebridge.media.MediaService media;

  public TeamsFetcher(ObjectMapper mapper, @Value("${kb.microsoft.graph-base:https://graph.microsoft.com/v1.0}") String graph,
      @Value("${KB_SYNC_HISTORY_DAYS:30}") int days, com.knowledgebridge.media.MediaService media) {
    this.mapper = mapper;
    this.media = media;
    this.graph = graph.strip().replaceAll("/+$", "");
    this.days = Math.max(1, Math.min(days, 365));
  }

  @Override
  public String provider() {
    return "teams";
  }

  @Override
  public boolean validSource(String source) {
    String s = source.strip();
    if (RECORDINGS.equalsIgnoreCase(s) || MEETINGS.equalsIgnoreCase(s)) return true;
    if (s.startsWith(MEETING)) return s.length() <= 2000 && s.substring(MEETING.length()).startsWith("https://teams.microsoft.com/");
    String[] parts = source.strip().split("/", -1);
    return parts.length == 2 && !parts[0].isBlank() && !parts[1].isBlank() && source.length() <= 200;
  }

  @Override
  public String accountLabel(String token, JsonNode tokenResponse) {
    JsonNode me = ApiHttp.getJson(mapper, graph + "/me", ApiHttp.bearer(token));
    String name = me.path("userPrincipalName").asText("");
    return name.isEmpty() ? me.path("displayName").asText(null) : name;
  }

  private String idOf(JsonNode listing, String displayName) {
    for (JsonNode node : listing.path("value")) {
      if (displayName.equalsIgnoreCase(node.path("displayName").asText().strip())) return node.path("id").asText();
    }
    throw new ProviderError("not-found");
  }

  @Override
  public List<Item> list(String token, String source) {
    String s = source.strip();
    if (RECORDINGS.equalsIgnoreCase(s)) return recordings(token);
    if (MEETINGS.equalsIgnoreCase(s)) return meetings(token);
    if (s.startsWith(MEETING)) return transcripts(token, s.substring(MEETING.length()));
    String[] parts = source.strip().split("/", -1);
    String team = idOf(ApiHttp.getJson(mapper, graph + "/me/joinedTeams", ApiHttp.bearer(token)), parts[0].strip());
    String channel = idOf(ApiHttp.getJson(mapper, graph + "/teams/" + ApiHttp.enc(team) + "/channels", ApiHttp.bearer(token)), parts[1].strip());
    Instant horizon = Instant.now().minusSeconds(days * 86_400L);
    Map<String, List<String>> byDay = new TreeMap<>();
    String url = graph + "/teams/" + ApiHttp.enc(team) + "/channels/" + ApiHttp.enc(channel) + "/messages?$top=50";
    for (int page = 0; page < MAX_PAGES && url != null; page++) {
      JsonNode json = ApiHttp.getJson(mapper, url, ApiHttp.bearer(token));
      boolean older = false;
      for (JsonNode message : json.path("value")) {
        Instant modified = Instant.parse(message.path("lastModifiedDateTime").asText("1970-01-01T00:00:00Z"));
        if (modified.isBefore(horizon)) older = true;
        Instant created = Instant.parse(message.path("createdDateTime").asText("1970-01-01T00:00:00Z"));
        if (created.isBefore(horizon) || !"message".equals(message.path("messageType").asText()) || message.hasNonNull("deletedDateTime")) continue;
        String body = message.path("body").path("content").asText("");
        String text = "html".equals(message.path("body").path("contentType").asText()) ? Text.html(body) : body.strip();
        if (text.isEmpty()) continue;
        String from = message.path("from").path("user").path("displayName").asText("");
        byDay.computeIfAbsent(Text.day(created), k -> new ArrayList<>())
            .add(created.toString() + "\u0000[" + Text.time(created) + "] " + (from.isEmpty() ? "" : from + ": ") + text.replace('\n', ' '));
      }
      String next = json.path("@odata.nextLink").asText("");
      // Only links on the configured Graph host are followed: the host never comes from a response.
      url = older || next.isEmpty() || !next.startsWith(graph + "/") ? null : next;
    }
    List<Item> items = new ArrayList<>();
    for (Map.Entry<String, List<String>> day : byDay.entrySet()) {
      String transcript = String.join("\n", day.getValue().stream().sorted().map(line -> line.substring(line.indexOf('\u0000') + 1)).toList());
      items.add(new Item(day.getKey(), source.strip() + " · " + day.getKey(), "Synced from Microsoft Teams: " + source.strip(), Text.sha256Hex(transcript), () -> transcript));
    }
    return items;
  }

  /**
   * Meeting recordings and transcript files in the signed-in user's OneDrive "Recordings" folder, where Teams stores the
   * recordings of meetings they organised (Graph: GET /me/drive/root:/Recordings:/children with @odata.nextLink paging;
   * delegated permission Files.Read). Recordings are downloaded through the item's /content redirect and transcribed on this
   * server; .vtt files are read as timed transcripts.
   */
  List<Item> recordings(String token) {
    List<Item> items = new ArrayList<>();
    String url = graph + "/me/drive/root:/Recordings:/children?$top=100&$select=id,name,size,eTag,lastModifiedDateTime,file";
    for (int page = 0; page < MAX_PAGES && url != null && items.size() < MAX_RECORDINGS; page++) {
      JsonNode json = ApiHttp.getJson(mapper, url, ApiHttp.bearer(token));
      for (JsonNode file : json.path("value")) {
        if (!file.has("file") || items.size() >= MAX_RECORDINGS) continue;
        String id = file.path("id").asText("");
        String name = file.path("name").asText("Recording");
        long size = file.path("size").asLong(0);
        String mime = file.path("file").path("mimeType").asText("");
        String version = file.path("eTag").asText(file.path("lastModifiedDateTime").asText(""));
        String content = graph + "/me/drive/items/" + ApiHttp.enc(id) + "/content";
        if (id.isEmpty() || size <= 0) continue;
        if (com.knowledgebridge.media.MediaTypes.isMediaMime(mime) || com.knowledgebridge.media.MediaTypes.kindFor(name).isPresent()) {
          if (size > MAX_RECORDING_BYTES) continue;
          items.add(new Item(id, name, "Teams meeting recording (OneDrive), transcribed on this server", version,
              () -> media.transcribeRemote(name, path -> ApiHttp.download(content, ApiHttp.bearer(token), path, MAX_RECORDING_BYTES))));
        } else if (com.knowledgebridge.media.MediaTypes.isCaption(name) && size <= MAX_TRANSCRIPT_BYTES) {
          items.add(new Item(id, name, "Teams meeting transcript (OneDrive)", version, () -> caption(content, token)));
        }
      }
      String next = json.path("@odata.nextLink").asText("");
      url = next.isEmpty() || !next.startsWith(graph + "/") ? null : next;
    }
    return items;
  }

  /**
   * The transcripts of one meeting, found by its join URL (Graph: GET /me/onlineMeetings?$filter=JoinWebUrl eq '...',
   * then /me/onlineMeetings/{id}/transcripts and /transcripts/{id}/content?$format=text/vtt; delegated permissions
   * OnlineMeetings.Read and OnlineMeetingTranscript.Read.All). Speaker names come from the VTT voice tags.
   */
  List<Item> transcripts(String token, String joinUrl) {
    String filter = "JoinWebUrl eq '" + joinUrl.replace("'", "''") + "'";
    JsonNode meetings = ApiHttp.getJson(mapper, graph + "/me/onlineMeetings?$filter=" + ApiHttp.enc(filter), ApiHttp.bearer(token));
    JsonNode meeting = meetings.path("value").path(0);
    String meetingId = meeting.path("id").asText("");
    if (meetingId.isEmpty()) throw new ProviderError("not-found");
    String subject = meeting.path("subject").asText("Teams meeting");
    String base = graph + "/me/onlineMeetings/" + ApiHttp.enc(meetingId) + "/transcripts";
    List<Item> items = new ArrayList<>();
    for (JsonNode transcript : ApiHttp.getJson(mapper, base, ApiHttp.bearer(token)).path("value")) {
      String id = transcript.path("id").asText("");
      if (id.isEmpty()) continue;
      String created = transcript.path("createdDateTime").asText("");
      String content = base + "/" + ApiHttp.enc(id) + "/content?$format=" + ApiHttp.enc("text/vtt");
      items.add(new Item(id, subject + (created.isEmpty() ? "" : " · " + created.substring(0, Math.min(10, created.length()))),
          "Teams meeting transcript", id + ":" + created, () -> caption(content, token)));
    }
    return items;
  }

  private static String caption(String url, String token) {
    try {
      return new com.knowledgebridge.media.CaptionParser().parse(ApiHttp.getBytes(url, ApiHttp.bearer(token)));
    } catch (com.knowledgebridge.ingest.ParseException e) {
      return "";
    }
  }

  /**
   * Ended online meetings of the signed-in user in the history window, one item per meeting: the Teams Copilot meeting
   * summary and action items when the organiser has a Microsoft 365 Copilot licence, then every transcript. Graph v1.0 (read
   * 2026-11-15): GET /me/calendarView (Calendars.Read) for the meetings and their join URLs, /me/onlineMeetings?$filter=
   * JoinWebUrl for the meeting id, /transcripts and /content?$format=text/vtt, and /copilot/users/{id}/onlineMeetings/{id}/
   * aiInsights for the summary (only after the meeting ends, up to four hours later; refused without a licence, which only
   * means no summary). A meeting with neither transcript nor summary yet is skipped and picked up by a later sync.
   */
  List<Item> meetings(String token) {
    String userId = ApiHttp.getJson(mapper, graph + "/me?$select=id", ApiHttp.bearer(token)).path("id").asText("");
    Instant now = Instant.now();
    String url = graph + "/me/calendarView?startDateTime=" + ApiHttp.enc(now.minusSeconds(days * 86_400L).toString())
        + "&endDateTime=" + ApiHttp.enc(now.toString()) + "&$top=50&$select="
        + ApiHttp.enc("id,subject,end,isOnlineMeeting,onlineMeeting");
    List<Item> items = new ArrayList<>();
    for (int page = 0; page < MAX_PAGES && url != null && items.size() < MAX_MEETINGS; page++) {
      JsonNode json = ApiHttp.getJson(mapper, url, ApiHttp.bearer(token));
      for (JsonNode event : json.path("value")) {
        String joinUrl = event.path("onlineMeeting").path("joinUrl").asText("");
        if (!event.path("isOnlineMeeting").asBoolean(false) || !joinUrl.startsWith("https://teams.microsoft.com/")) continue;
        if (items.size() >= MAX_MEETINGS) break;
        Item meeting = meeting(token, userId, event.path("subject").asText("Teams meeting"), joinUrl);
        if (meeting != null) items.add(meeting);
      }
      String next = json.path("@odata.nextLink").asText("");
      url = next.isEmpty() || !next.startsWith(graph + "/") ? null : next;
    }
    return items;
  }

  private Item meeting(String token, String userId, String subject, String joinUrl) {
    String filter = "JoinWebUrl eq '" + joinUrl.replace("'", "''") + "'";
    JsonNode found;
    try {
      found = ApiHttp.getJson(mapper, graph + "/me/onlineMeetings?$filter=" + ApiHttp.enc(filter), ApiHttp.bearer(token))
          .path("value").path(0);
    } catch (ProviderError e) {
      if ("not-found".equals(e.code())) return null; // meetings of other organisers are not visible to this user
      throw e;
    }
    String meetingId = found.path("id").asText("");
    if (meetingId.isEmpty()) return null;
    String base = graph + "/me/onlineMeetings/" + ApiHttp.enc(meetingId);
    List<String> transcriptIds = new ArrayList<>();
    for (JsonNode t : ApiHttp.getJson(mapper, base + "/transcripts", ApiHttp.bearer(token)).path("value")) {
      if (!t.path("id").asText("").isEmpty()) transcriptIds.add(t.path("id").asText());
    }
    String summary = summary(token, userId, meetingId);
    if (transcriptIds.isEmpty() && summary.isEmpty()) return null;
    String version = Text.sha256Hex(String.join(",", transcriptIds) + "|" + summary);
    String itemId = "meeting-" + Text.sha256Hex(meetingId).substring(0, 32);
    return new Item(itemId, subject, "Teams meeting (transcript and summary)", version, () -> {
      StringBuilder out = new StringBuilder();
      if (!summary.isEmpty()) out.append("## Meeting summary (Teams Copilot)\n\n").append(summary).append("\n\n");
      for (String id : transcriptIds) {
        String transcript = caption(base + "/transcripts/" + ApiHttp.enc(id) + "/content?$format=" + ApiHttp.enc("text/vtt"), token);
        if (!transcript.isBlank()) out.append("## Transcript\n\n").append(transcript).append("\n\n");
      }
      return out.toString().strip();
    });
  }

  /** The Copilot meeting notes and action items as Markdown, or "" when there are none or the licence is missing. */
  String summary(String token, String userId, String meetingId) {
    if (userId.isEmpty()) return "";
    String base = graph + "/copilot/users/" + ApiHttp.enc(userId) + "/onlineMeetings/" + ApiHttp.enc(meetingId) + "/aiInsights";
    StringBuilder out = new StringBuilder();
    try {
      for (JsonNode ref : ApiHttp.getJson(mapper, base, ApiHttp.bearer(token)).path("value")) {
        String id = ref.path("id").asText("");
        JsonNode insight = id.isEmpty() ? ref : ApiHttp.getJson(mapper, base + "/" + ApiHttp.enc(id), ApiHttp.bearer(token));
        for (JsonNode note : insight.path("meetingNotes")) {
          out.append("### ").append(note.path("title").asText("Notes")).append("\n\n").append(note.path("text").asText("").strip()).append('\n');
          for (JsonNode point : note.path("subpoints")) {
            out.append("- **").append(point.path("title").asText("")).append("** ").append(point.path("text").asText("").strip()).append('\n');
          }
          out.append('\n');
        }
        if (insight.path("actionItems").size() > 0) {
          out.append("### Action items\n\n");
          for (JsonNode action : insight.path("actionItems")) {
            String owner = action.path("ownerDisplayName").asText("");
            String detail = action.path("text").asText("").strip();
            out.append("- ").append(action.path("title").asText("").strip()).append(owner.isEmpty() ? "" : " (" + owner + ")")
                .append(detail.isEmpty() ? "" : ": " + detail).append('\n');
          }
        }
      }
    } catch (ProviderError e) {
      if ("unauthorized".equals(e.code()) || "rate-limited".equals(e.code())) throw e;
      return ""; // no Copilot licence, not ready yet, or a channel meeting
    }
    return out.toString().strip();
  }

  @Override
  public java.util.Set<String> hosts(String source) {
    return java.util.Set.of(SourceFetcher.hostOf(graph));
  }
}
