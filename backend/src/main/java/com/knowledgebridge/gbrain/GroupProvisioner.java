package com.knowledgebridge.gbrain;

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
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Creates and removes a group's GBrain source and token by running the host script
 * {@code backend/scripts/group-admin.sh}. The command is a fixed argument array (never a shell string), the group id is
 * validated again here, and the script's output (which contains the new token) is never logged.
 * In the container installation ({@code kb.groups.runner=http}) the same steps run inside the GBrain container: the
 * backend posts to its private group-admin endpoint ({@code kb.groups.url}) with the admin token read from
 * {@code kb.groups.token-file}. Without a script or URL configured, provisioning is reported as unavailable.
 */
@Component
public class GroupProvisioner {
  public static final Pattern GROUP_ID = Pattern.compile("^[a-z][a-z0-9-]{1,30}$");
  private static final Logger log = LoggerFactory.getLogger(GroupProvisioner.class);
  private static final int MAX_OUTPUT = 64 * 1024;

  public static class ProvisioningFailed extends RuntimeException {
    public ProvisioningFailed(String message) {
      super(message, null, false, false);
    }
  }

  private final String script;
  private final String runner;
  private final String distro;
  private final String url;
  private final String tokenFile;

  /** Reads the provisioning settings; {@code runner} is wsl, bash or http. */
  public GroupProvisioner(@Value("${kb.groups.script:}") String script, @Value("${kb.groups.runner:wsl}") String runner,
      @Value("${kb.groups.distro:Ubuntu-26.04}") String distro, @Value("${kb.groups.url:}") String url,
      @Value("${kb.groups.token-file:/shared/gbrain/admin.token}") String tokenFile) {
    this.script = script == null ? "" : script.strip();
    this.runner = runner;
    this.distro = distro;
    this.url = url == null ? "" : url.strip().replaceAll("/+$", "");
    this.tokenFile = tokenFile;
  }

  /** True when group sources can be created on this server. */
  public boolean available() {
    return "http".equals(runner) ? !url.isEmpty() : !script.isEmpty();
  }

  /** Registers the source and returns the new read/write token for it. */
  public String create(String groupId) {
    String output = run("create", groupId);
    for (String line : output.split("\\R")) {
      if (line.startsWith("TOKEN=") && line.length() > 12) return line.substring(6).strip();
    }
    throw new ProvisioningFailed("no token returned");
  }

  public void remove(String groupId) {
    run("remove", groupId);
  }

  // One script at a time: it stops and restarts the single-writer search service.
  private synchronized String run(String action, String groupId) {
    if (!available()) throw new ProvisioningFailed("not configured");
    if (!GROUP_ID.matcher(groupId).matches()) throw new ProvisioningFailed("invalid group id");
    if ("http".equals(runner)) return post(action, groupId);
    List<String> command = new ArrayList<>();
    if ("wsl".equals(runner)) command.addAll(List.of("wsl.exe", "-d", distro, "--exec", "bash"));
    else command.add("bash");
    command.addAll(List.of(script, action, groupId));
    try {
      Process process = new ProcessBuilder(command).redirectErrorStream(false).start();
      process.getOutputStream().close();
      byte[] out = read(process.getInputStream());
      byte[] err = read(process.getErrorStream());
      if (!process.waitFor(180, TimeUnit.SECONDS)) {
        process.destroyForcibly();
        throw new ProvisioningFailed("timed out");
      }
      if (process.exitValue() != 0) {
        // stderr never contains the token; stdout might, so only stderr is logged.
        log.warn("group-admin {} {} failed (exit {}): {}", action, groupId, process.exitValue(),
            new String(err, StandardCharsets.UTF_8).strip().replaceAll("\\s+", " "));
        throw new ProvisioningFailed("script failed");
      }
      return new String(out, StandardCharsets.UTF_8);
    } catch (IOException e) {
      throw new ProvisioningFailed("could not start the host script");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ProvisioningFailed("interrupted");
    }
  }

  // The response body may contain the new token, so it is returned and never logged.
  private String post(String action, String groupId) {
    try {
      String token = Files.readString(Path.of(tokenFile), StandardCharsets.UTF_8).strip();
      HttpRequest request = HttpRequest.newBuilder(URI.create(url + "/groups/" + action + "/" + groupId))
          .header("Authorization", "Bearer " + token).timeout(Duration.ofSeconds(180))
          .POST(HttpRequest.BodyPublishers.noBody()).build();
      try (HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build()) {
        HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (response.statusCode() != 200) {
          log.warn("group-admin {} {} failed (HTTP {})", action, groupId, response.statusCode());
          throw new ProvisioningFailed("group service failed");
        }
        return response.body();
      }
    } catch (IOException e) {
      throw new ProvisioningFailed("could not reach the group service");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new ProvisioningFailed("interrupted");
    }
  }

  private static byte[] read(InputStream in) throws IOException {
    return in.readNBytes(MAX_OUTPUT);
  }
}
