package com.knowledgebridge.media;

import com.knowledgebridge.auth.AuditService;
import com.knowledgebridge.ingest.IngestionWorker;
import com.knowledgebridge.ingest.ParseException;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.media.BoundedProcess.Failed;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import java.util.function.BooleanSupplier;
import java.util.function.IntConsumer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * Recordings as knowledge. An upload is stored (streamed to disk, hashed on the way), checked for duplicate bytes, then
 * queued; a single background thread extracts audio, transcribes it with the local engine and writes the timestamped
 * transcript as the item's Markdown, and the normal ingest worker indexes it in GBrain. Nothing runs in the request.
 *
 * <p>Classification gate: the only engine is local, so recordings of every classification, restricted included, stay on
 * this machine. An outside speech service would have to be allowed per classification before it is added.
 */
@Service
public class MediaService implements ApplicationRunner {
  private static final Logger log = LoggerFactory.getLogger(MediaService.class);
  private static final Set<String> RUNNING = Set.of("queued", "extracting", "transcribing");

  private final MediaProperties props;
  private final MediaRepository media;
  private final KnowledgeRepository documents;
  private final IngestionWorker indexer;
  private final LocalTranscriber transcriber;
  private final AuditService audit;
  private final MediaSummarizer summarizer;
  private final Set<UUID> cancelled = ConcurrentHashMap.newKeySet();
  private final ExecutorService executor = Executors.newSingleThreadExecutor(runnable -> {
    Thread thread = new Thread(runnable, "media-transcribe");
    thread.setDaemon(true);
    return thread;
  });

  /** Wires the pipeline; nothing starts until {@link #run} re-queues unfinished work. */
  public MediaService(MediaProperties props, MediaRepository media, KnowledgeRepository documents, IngestionWorker indexer,
      LocalTranscriber transcriber, AuditService audit, MediaSummarizer summarizer) {
    this.summarizer = summarizer;
    this.props = props;
    this.media = media;
    this.documents = documents;
    this.indexer = indexer;
    this.transcriber = transcriber;
    this.audit = audit;
  }

  /** Recordings interrupted by a restart are transcribed again from the start. */
  @Override
  public void run(ApplicationArguments args) {
    for (UUID id : media.unfinished()) queue(id);
  }

  private Path storage() throws IOException {
    return Files.createDirectories(props.storage());
  }

  private Path work() throws IOException {
    return Files.createDirectories(props.storage().resolve("work"));
  }

  /**
   * Stores one uploaded recording and queues it. Rejects (ParseException) an unknown type, an empty or too large file, and
   * bytes identical to a recording that is already in the knowledge base ({@code duplicate_media}).
   */
  public UUID submit(String group, String title, String description, boolean downloadAllowed, String fileName,
      InputStream content, long ownerId, String entitiesJson) {
    if (fileName == null || fileName.isBlank() || fileName.length() > 255) throw new ParseException("unsupported_type");
    String kind = MediaTypes.kindFor(fileName).orElseThrow(() -> new ParseException("unsupported_type"));
    Path temp = null;
    try {
      temp = Files.createTempFile(work(), "upload-", ".part");
      String sha = copyHashed(content, temp);
      long size = Files.size(temp);
      if (size == 0) throw new ParseException("empty_file");
      if (media.sameBytes(sha).isPresent()) throw new ParseException("duplicate_media");
      String effectiveTitle = title == null || title.isBlank() ? stripExtension(fileName) : title.strip();
      UUID id = documents.insert(group, effectiveTitle, description, kind, fileName, downloadAllowed, "", ownerId, entitiesJson);
      String storageName = id + "." + MediaTypes.extension(fileName);
      Files.move(temp, storage().resolve(storageName), StandardCopyOption.REPLACE_EXISTING);
      temp = null;
      media.insert(id, kind, fileName, MediaTypes.mimeFor(fileName), size, sha, storageName);
      queue(id);
      return id;
    } catch (IOException e) {
      throw new ParseException("storage_failed", e);
    } finally {
      deleteQuietly(temp);
    }
  }

  /** Copies at most maxBytes and returns the SHA-256 of what was copied; anything longer is too_large. */
  private String copyHashed(InputStream content, Path target) throws IOException {
    MessageDigest digest;
    try {
      digest = MessageDigest.getInstance("SHA-256");
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
    long total = 0;
    byte[] buffer = new byte[64 * 1024];
    try (InputStream in = new DigestInputStream(content, digest); OutputStream out = Files.newOutputStream(target)) {
      int read;
      while ((read = in.read(buffer)) > 0) {
        total += read;
        if (total > props.maxBytes()) throw new ParseException("too_large");
        out.write(buffer, 0, read);
      }
    }
    return HexFormat.of().formatHex(digest.digest());
  }

  private void queue(UUID id) {
    cancelled.remove(id);
    executor.submit(() -> process(id));
  }

  /** Runs the pipeline for one recording. Public for tests; normally called on the media thread. */
  public void process(UUID id) {
    var asset = media.find(id).orElse(null);
    var row = documents.find(id).orElse(null);
    if (asset == null || row == null || asset.storageName() == null) return;
    if (cancelled.remove(id)) return;
    documents.setStatus(id, "processing", null);
    media.phase(id, "extracting", 0, null);
    try {
      Path source = storage().resolve(asset.storageName());
      Path checkpoint = checkpoint(id);
      IndexedMedia searchable = extract(source, work(), asset.kind(), progress -> {
        if (progress == 0) media.phase(id, "transcribing", 0, null);
        else media.progress(id, progress);
      }, () -> cancelled.contains(id), checkpoint);
      LocalTranscriber.Result result = searchable.result();
      String transcript = searchable.transcript();
      String markdown = header(asset.kind(), result) + (transcript.isBlank() ? "" : summarizer.summarize(id, transcript))
          + transcript + searchable.scenes();
      documents.setMarkdown(id, markdown);
      media.finished(id, result.durationSeconds(), result.engine(), result.language());
      deleteQuietly(checkpoint);
      if (!props.keepOriginal()) {
        deleteQuietly(source);
        media.discardOriginal(id);
      }
      indexer.process(id);
    } catch (Failed e) {
      fail(id, e.code());
    } catch (ParseException e) {
      fail(id, e.code());
    } catch (IOException | RuntimeException e) {
      log.error("Transcription of {} failed", id, e);
      fail(id, "internal_error");
    } finally {
      cancelled.remove(id);
    }
  }

  private record IndexedMedia(LocalTranscriber.Result result, String transcript, String scenes) {}

  /** Where a recording's finished segments are saved while it transcribes, so a paused or interrupted run can resume. */
  private Path checkpoint(UUID id) throws IOException {
    return work().resolve(id + ".resume.jsonl");
  }

  private IndexedMedia extract(Path source, Path work, String kind, IntConsumer progress, BooleanSupplier cancelled,
      Path checkpoint) {
    boolean video = MediaTypes.VIDEO.equals(kind);
    LocalTranscriber.Result result;
    Failed missingSpeech = null;
    try {
      result = transcriber.transcribe(source, work, progress, cancelled, checkpoint);
    } catch (Failed failure) {
      if (!video || !Set.of("no_speech", "unreadable_media", "engine_missing").contains(failure.code())) throw failure;
      int duration = transcriber.probeSeconds(source, work);
      if (duration <= 0 || duration > props.maxSeconds()) throw failure;
      result = new LocalTranscriber.Result(List.of(), "", duration, "visual");
      missingSpeech = failure;
    }
    String scenes = video ? VideoScenes.extract(props.ffmpeg(), source, work, result.durationSeconds(), cancelled) : "";
    if (missingSpeech != null && scenes.isBlank()) throw missingSpeech;
    String transcript = result.segments().isEmpty() ? "" : TranscriptMarkdown.render(result.segments());
    return new IndexedMedia(result, transcript, scenes);
  }

  private void fail(UUID id, String code) {
    // A paused (cancelled) recording keeps how far it got: its saved segments resume from there.
    int reached = "cancelled".equals(code) ? media.find(id).map(MediaRepository.Asset::progress).orElse(0) : 0;
    media.phase(id, "cancelled".equals(code) ? "cancelled" : "failed", reached, code);
    documents.setStatus(id, "failed", code);
  }

  private static String header(String kind, LocalTranscriber.Result result) {
    long s = result.durationSeconds();
    String length = String.format(java.util.Locale.ROOT, "%d:%02d:%02d", s / 3600, (s / 60) % 60, s % 60);
    String language = result.language() == null || result.language().isBlank() ? "" : ", language " + result.language();
    return (result.segments().isEmpty() ? "_Visual content of a " : "_Transcript of a ") + kind + " recording, " + length + language + "._\n\n";
  }

  /**
   * Pauses a queued or running transcription: it stops, keeps the segments finished so far, and shows as paused (phase
   * cancelled). {@link #retry} resumes it from the last saved segment.
   */
  public void cancel(UUID id, long actorId) {
    var asset = media.find(id).orElseThrow(com.knowledgebridge.web.NotFoundException::new);
    if (!RUNNING.contains(asset.phase())) throw new IllegalArgumentException("not-running");
    cancelled.add(id);
    if ("queued".equals(asset.phase())) fail(id, "cancelled");
    audit.record(actorId, "media.cancel", id.toString(), null);
  }

  /**
   * Resumes a paused recording, or transcribes a failed one again; either continues after the last saved segment. Needs
   * the original, so it is refused once that was discarded.
   */
  public void retry(UUID id, long actorId) {
    var asset = media.find(id).orElseThrow(com.knowledgebridge.web.NotFoundException::new);
    if (asset.storageName() == null) throw new IllegalArgumentException("original-discarded");
    if (!Set.of("failed", "cancelled").contains(asset.phase())) throw new IllegalArgumentException("not-failed");
    media.phase(id, "queued", 0, null);
    documents.setStatus(id, "pending", null);
    queue(id);
    audit.record(actorId, "media.retry", id.toString(), null);
  }

  /** The stored original for the player, if it is still kept. */
  public Optional<Path> original(UUID id) {
    return media.find(id).filter(a -> a.storageName() != null).map(a -> props.storage().resolve(a.storageName()))
        .filter(Files::isRegularFile);
  }

  /**
   * For plugins: downloads one remote recording into a temporary file with {@code download}, transcribes it locally and
   * returns the transcript Markdown. Runs on the caller's (sync) thread; the temporary file is always deleted. Returns ""
   * when the recording cannot be transcribed, so one bad file never fails a whole folder.
   */
  public String transcribeRemote(String fileName, Consumer<Path> download) {
    Path temp = null;
    try {
      temp = Files.createTempFile(work(), "remote-", "." + MediaTypes.extension(fileName));
      download.accept(temp);
      String kind = MediaTypes.kindFor(fileName).orElse(MediaTypes.AUDIO);
      IndexedMedia searchable = extract(temp, work(), kind, p -> {}, () -> false, null);
      return header(kind, searchable.result()) + searchable.transcript() + searchable.scenes();
    } catch (Failed | ParseException e) {
      log.info("Remote recording {} not transcribed: {}", fileName, e.getMessage());
      return "";
    } catch (IOException e) {
      return "";
    } finally {
      deleteQuietly(temp);
    }
  }

  /** Once a day: removes stored originals whose item was permanently deleted, and temporary files older than a day. */
  @Scheduled(initialDelay = 600_000, fixedDelay = 86_400_000)
  public void sweep() {
    try {
      Set<String> owned = new HashSet<>(media.storedNames());
      try (var files = Files.list(storage())) {
        files.filter(Files::isRegularFile).filter(p -> !owned.contains(p.getFileName().toString())).forEach(MediaService::deleteQuietly);
      }
      long cutoff = System.currentTimeMillis() - 86_400_000L;
      try (var files = Files.list(work())) {
        files.filter(p -> p.toFile().lastModified() < cutoff).forEach(MediaService::deleteQuietly);
      }
    } catch (IOException e) {
      log.warn("Media sweep failed: {}", e.getMessage());
    }
  }

  private static void deleteQuietly(Path path) {
    if (path == null) return;
    try {
      Files.deleteIfExists(path);
    } catch (IOException e) {
      log.debug("Could not delete {}; sweep() retries daily", path);
    }
  }

  private static String stripExtension(String name) {
    int dot = name.lastIndexOf('.');
    return dot > 0 ? name.substring(0, dot) : name;
  }
}
