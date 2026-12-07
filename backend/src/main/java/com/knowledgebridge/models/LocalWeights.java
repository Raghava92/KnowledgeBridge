package com.knowledgebridge.models;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.ai.EndpointGuard;
import com.knowledgebridge.web.NotFoundException;
import com.knowledgebridge.web.UnavailableException;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Local models whose weights sit in a folder the operator chose ({@code KB_MODELS_DIR}). Weights are never loaded by
 * this application: a listed GGUF file or safetensors folder is registered with the Ollama runtime by the
 * {@code ollama create} command (the documented import path: a Modelfile with {@code FROM <path>}). Only entries
 * found under the folder can be imported, the Modelfile is generated here, and the command runs without a shell.
 */
@Service
public class LocalWeights {
  public record Weight(String path, String kind, long sizeBytes) {}

  public record Options(boolean configured, List<Weight> weights, List<String> remoteHosts, boolean importAvailable) {}

  public record Job(String id, String name, String path, String status, String message) {}

  static final Pattern NAME = Pattern.compile("^[a-z0-9][a-z0-9._-]{0,62}$");
  private static final Pattern SHARD = Pattern.compile("^(.+)-(\\d{5})-of-(\\d{5})\\.gguf$");
  private static final Pattern MODEL_NAME = Pattern.compile("^[A-Za-z0-9][A-Za-z0-9/_.:-]{0,199}$");
  private static final int MAX_LISTED = 200;
  private static final int MAX_DEPTH = 4;
  private static final Map<String, String> RUNTIMES = Map.of("pc", "http://127.0.0.1:11434", "ssh", "http://127.0.0.1:11435");
  private static final HttpClient HTTP = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER)
      .connectTimeout(Duration.ofSeconds(4)).build();

  private final String modelsDir;
  private final List<String> ollama;
  private final long timeoutMinutes;
  private final ObjectMapper mapper;
  private final List<String> remoteHosts;
  private final ExecutorService runner = Executors.newSingleThreadExecutor(r -> {
    Thread t = new Thread(r, "model-import");
    t.setDaemon(true);
    return t;
  });
  private final Map<String, Job> jobs = Collections.synchronizedMap(new LinkedHashMap<>() {
    @Override
    protected boolean removeEldestEntry(Map.Entry<String, Job> eldest) {
      return size() > 20;
    }
  });

  public LocalWeights(ObjectMapper mapper, @Value("${KB_MODELS_DIR:}") String modelsDir,
      @Value("${KB_OLLAMA_COMMAND:ollama}") String ollamaCommand, @Value("${KB_LOCAL_MODEL_HOSTS:}") String hosts,
      @Value("${kb.models.import-timeout-minutes:120}") long timeoutMinutes) {
    this.mapper = mapper;
    this.modelsDir = modelsDir == null ? "" : modelsDir.strip();
    this.ollama = Arrays.stream(ollamaCommand.strip().split("\\s+")).filter(s -> !s.isEmpty()).toList();
    this.timeoutMinutes = timeoutMinutes;
    this.remoteHosts = Arrays.stream(hosts.split(",")).map(s -> s.strip().toLowerCase(Locale.ROOT))
        .filter(s -> !s.isEmpty()).toList();
    EndpointGuard.allowRemoteRuntimeHosts(this.remoteHosts);
  }

  public Options options() {
    Path root = root();
    return new Options(!modelsDir.isEmpty(), root == null ? List.of() : list(root), remoteHosts, !ollama.isEmpty());
  }

  private Path root() {
    if (modelsDir.isEmpty()) return null;
    try {
      Path root = Path.of(modelsDir).toRealPath();
      return Files.isDirectory(root) ? root : null;
    } catch (IOException | RuntimeException e) {
      return null;
    }
  }

  private static boolean plain(String text) {
    return text.chars().noneMatch(c -> c < 0x20 || c == 0x7f || c == '"' || c == '\'');
  }

  private static String relative(Path root, Path path) {
    return root.relativize(path).toString().replace('\\', '/');
  }

  List<Weight> list(Path root) {
    List<Weight> found = new ArrayList<>();
    try (Stream<Path> walk = Files.walk(root, MAX_DEPTH)) {
      walk.filter(p -> !p.equals(root)).forEach(p -> {
        if (found.size() >= MAX_LISTED || Files.isSymbolicLink(p) || !plain(p.toString())) return;
        String file = p.getFileName().toString();
        String lower = file.toLowerCase(Locale.ROOT);
        try {
          if (Files.isRegularFile(p) && lower.endsWith(".gguf")) {
            var shard = SHARD.matcher(file);
            if (shard.matches()) {
              if (shard.group(2).equals("00001")) found.add(new Weight(relative(root, p), "gguf-split", Files.size(p)));
            } else {
              found.add(new Weight(relative(root, p), "gguf", Files.size(p)));
            }
          } else if (Files.isDirectory(p) && Files.isRegularFile(p.resolve("config.json")) && hasSafetensors(p)) {
            found.add(new Weight(relative(root, p), "safetensors", 0));
          }
        } catch (IOException e) {
          // an unreadable entry is simply not offered
        }
      });
    } catch (IOException | RuntimeException e) {
      return List.of();
    }
    found.sort(Comparator.comparing(Weight::path));
    return found;
  }

  private static boolean hasSafetensors(Path dir) {
    try (Stream<Path> files = Files.list(dir)) {
      return files.anyMatch(f -> f.getFileName().toString().toLowerCase(Locale.ROOT).endsWith(".safetensors"));
    } catch (IOException e) {
      return false;
    }
  }

  /** Models the runtime already has. {@code runtime} is "pc" (this PC) or "ssh" (the private tunnel). */
  public List<String> installed(String runtime) {
    String base = RUNTIMES.get(runtime);
    if (base == null) throw new Rejected("runtime");
    try {
      HttpResponse<InputStream> response = HTTP.send(
          HttpRequest.newBuilder(URI.create(base + "/api/tags")).timeout(Duration.ofSeconds(6)).GET().build(),
          HttpResponse.BodyHandlers.ofInputStream());
      try (InputStream in = response.body()) {
        byte[] data = in.readNBytes(2 * 1024 * 1024);
        if (response.statusCode() != 200) throw new UnavailableException("Model runtime answered " + response.statusCode(), null);
        JsonNode models = mapper.readTree(new String(data, StandardCharsets.UTF_8)).path("models");
        List<String> names = new ArrayList<>();
        for (JsonNode model : models) {
          String name = model.path("name").asText("");
          if (MODEL_NAME.matcher(name).matches()) names.add(name);
        }
        return names.stream().limit(500).toList();
      }
    } catch (IOException e) {
      throw new UnavailableException("The model runtime is not reachable", e);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new UnavailableException("interrupted", e);
    }
  }

  public Job start(String path, String name) {
    Path root = root();
    if (root == null) throw new Rejected("models-folder-not-configured");
    if (ollama.isEmpty()) throw new Rejected("runtime-command-not-configured");
    String id = name == null ? "" : name.strip().toLowerCase(Locale.ROOT);
    if (!NAME.matcher(id).matches()) throw new Rejected("name");
    String wanted = path == null ? "" : path.strip().replace('\\', '/');
    Weight weight = list(root).stream().filter(w -> w.path().equals(wanted)).findFirst()
        .orElseThrow(() -> new Rejected("weights-not-found"));
    synchronized (jobs) {
      boolean busy = jobs.values().stream().anyMatch(j -> j.status().equals("queued") || j.status().equals("running"));
      if (busy) throw new Rejected("import-in-progress");
      Job job = new Job(UUID.randomUUID().toString(), "kb-" + id, weight.path(), "queued", null);
      jobs.put(job.id(), job);
      Path target = root.resolve(weight.path()).normalize();
      runner.submit(() -> run(job, weight, target));
      return job;
    }
  }

  public Job job(String id) {
    Job job = jobs.get(id);
    if (job == null) throw new NotFoundException();
    return job;
  }

  private void update(Job job, String status, String message) {
    jobs.put(job.id(), new Job(job.id(), job.name(), job.path(), status, message));
  }

  private void run(Job job, Weight weight, Path target) {
    update(job, "running", null);
    Path temp = null;
    try {
      String from = target.toString().replace('\\', '/');
      if (weight.kind().equals("gguf-split")) {
        String prefix = SHARD.matcher(target.getFileName().toString()).replaceFirst("$1");
        from = target.getParent().toString().replace('\\', '/') + "/" + prefix + "-*.gguf";
      }
      temp = Files.createTempDirectory("kb-modelfile");
      Path modelfile = temp.resolve("Modelfile");
      Files.writeString(modelfile, "FROM " + from + "\n", StandardCharsets.UTF_8);
      List<String> command = new ArrayList<>(ollama);
      command.addAll(List.of("create", job.name(), "-f", modelfile.toString()));
      Process process = new ProcessBuilder(command).redirectErrorStream(true).start();
      StringBuilder tail = new StringBuilder();
      Thread reader = new Thread(() -> {
        try (InputStream in = process.getInputStream()) {
          byte[] buffer = new byte[2048];
          int n;
          while ((n = in.read(buffer)) > 0) {
            synchronized (tail) {
              tail.append(new String(buffer, 0, n, StandardCharsets.UTF_8));
              if (tail.length() > 4000) tail.delete(0, tail.length() - 2000);
            }
          }
        } catch (IOException e) {
          // the process ended
        }
      });
      reader.setDaemon(true);
      reader.start();
      if (!process.waitFor(timeoutMinutes, TimeUnit.MINUTES)) {
        process.destroyForcibly();
        update(job, "failed", "The import took too long and was stopped.");
        return;
      }
      reader.join(2000);
      if (process.exitValue() == 0) {
        update(job, "done", "Registered as " + job.name() + ". Add it below and test the connection.");
      } else {
        String output;
        synchronized (tail) {
          output = tail.toString();
        }
        update(job, "failed", "The runtime refused the import: " + lastLine(output));
      }
    } catch (IOException e) {
      update(job, "failed", "The runtime command could not be started. Check KB_OLLAMA_COMMAND.");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      update(job, "failed", "Interrupted.");
    } finally {
      if (temp != null) {
        try (Stream<Path> files = Files.walk(temp)) {
          files.sorted(Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        } catch (IOException e) {
          // temporary files only
        }
      }
    }
  }

  private static String lastLine(String output) {
    String[] lines = output.replaceAll("\\u001B\\[[0-9;?]*[A-Za-z]", "").replace('\r', '\n').split("\n");
    for (int i = lines.length - 1; i >= 0; i--) {
      String line = lines[i].strip();
      if (!line.isEmpty()) return line.length() > 300 ? line.substring(0, 300) : line;
    }
    return "no details";
  }
}
