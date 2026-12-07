package com.knowledgebridge.media;

import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/** Which file names are recordings, and whether each is audio or video. Captions (.vtt, .srt) are documents, not media. */
public final class MediaTypes {
  public static final String AUDIO = "audio";
  public static final String VIDEO = "video";

  private static final Map<String, String> KINDS = Map.ofEntries(
      Map.entry("mp3", AUDIO), Map.entry("wav", AUDIO), Map.entry("m4a", AUDIO), Map.entry("aac", AUDIO),
      Map.entry("ogg", AUDIO), Map.entry("oga", AUDIO), Map.entry("opus", AUDIO), Map.entry("flac", AUDIO),
      Map.entry("mp4", VIDEO), Map.entry("mov", VIDEO), Map.entry("mkv", VIDEO), Map.entry("webm", VIDEO),
      Map.entry("avi", VIDEO), Map.entry("m4v", VIDEO));
  private static final Map<String, String> MIMES = Map.ofEntries(
      Map.entry("mp3", "audio/mpeg"), Map.entry("wav", "audio/wav"), Map.entry("m4a", "audio/mp4"), Map.entry("aac", "audio/aac"),
      Map.entry("ogg", "audio/ogg"), Map.entry("oga", "audio/ogg"), Map.entry("opus", "audio/ogg"), Map.entry("flac", "audio/flac"),
      Map.entry("mp4", "video/mp4"), Map.entry("mov", "video/quicktime"), Map.entry("mkv", "video/x-matroska"),
      Map.entry("webm", "video/webm"), Map.entry("avi", "video/x-msvideo"), Map.entry("m4v", "video/mp4"));
  private static final Set<String> CAPTIONS = Set.of("vtt", "srt");

  private MediaTypes() {}

  public static String extension(String fileName) {
    int dot = fileName == null ? -1 : fileName.lastIndexOf('.');
    return dot < 0 ? "" : fileName.substring(dot + 1).toLowerCase(Locale.ROOT);
  }

  public static Optional<String> kindFor(String fileName) {
    return Optional.ofNullable(KINDS.get(extension(fileName)));
  }

  /** The type served to the player; never the type the uploader claimed. */
  public static String mimeFor(String fileName) {
    return MIMES.getOrDefault(extension(fileName), "application/octet-stream");
  }

  public static boolean isMediaType(String documentType) {
    return AUDIO.equals(documentType) || VIDEO.equals(documentType);
  }

  public static boolean isCaption(String fileName) {
    return CAPTIONS.contains(extension(fileName));
  }

  /** Provider listings give a MIME type; this decides whether a remote file is a recording worth transcribing. */
  public static boolean isMediaMime(String mime) {
    return mime != null && (mime.startsWith("audio/") || mime.startsWith("video/"));
  }
}
