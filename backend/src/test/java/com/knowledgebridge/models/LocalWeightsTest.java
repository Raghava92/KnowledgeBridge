package com.knowledgebridge.models;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.ai.EndpointGuard;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class LocalWeightsTest {
  @TempDir Path dir;

  @AfterEach
  void reset() {
    EndpointGuard.allowRemoteRuntimeHosts(List.of());
  }

  private LocalWeights weights(String folder, String command) {
    return new LocalWeights(new ObjectMapper(), folder, command, "", 1);
  }

  @Test
  void listsOnlyWeightFilesAndFoldersInsideTheConfiguredFolder() throws Exception {
    Files.writeString(dir.resolve("small.gguf"), "x");
    Files.writeString(dir.resolve("notes.txt"), "x");
    Files.createDirectories(dir.resolve("llama/sub"));
    Files.writeString(dir.resolve("llama/config.json"), "{}");
    Files.writeString(dir.resolve("llama/model.safetensors"), "x");
    Files.createDirectories(dir.resolve("noconfig"));
    Files.writeString(dir.resolve("noconfig/model.safetensors"), "x");
    Files.writeString(dir.resolve("big-00001-of-00002.gguf"), "x");
    Files.writeString(dir.resolve("big-00002-of-00002.gguf"), "x");

    LocalWeights.Options options = weights(dir.toString(), "ollama").options();

    assertThat(options.configured()).isTrue();
    assertThat(options.weights()).extracting(LocalWeights.Weight::path, LocalWeights.Weight::kind)
        .containsExactly(org.assertj.core.groups.Tuple.tuple("big-00001-of-00002.gguf", "gguf-split"),
            org.assertj.core.groups.Tuple.tuple("llama", "safetensors"),
            org.assertj.core.groups.Tuple.tuple("small.gguf", "gguf"));
  }

  @Test
  void nothingIsOfferedWithoutAFolder() {
    assertThat(weights("", "ollama").options().configured()).isFalse();
    assertThat(weights("", "ollama").options().weights()).isEmpty();
    assertThat(weights(dir.resolve("missing").toString(), "ollama").options().weights()).isEmpty();
    assertThatThrownBy(() -> weights("", "ollama").start("a.gguf", "x")).isInstanceOf(Rejected.class);
  }

  @Test
  void importRefusesPathsOutsideTheListAndBadNames() throws Exception {
    Files.writeString(dir.resolve("small.gguf"), "x");
    LocalWeights service = weights(dir.toString(), "ollama");

    assertThatThrownBy(() -> service.start("../secret.gguf", "ok")).isInstanceOf(Rejected.class);
    assertThatThrownBy(() -> service.start("C:/Windows/system.ini", "ok")).isInstanceOf(Rejected.class);
    assertThatThrownBy(() -> service.start("small.gguf", "Bad Name!")).isInstanceOf(Rejected.class);
    assertThatThrownBy(() -> service.start("small.gguf", "a:b")).isInstanceOf(Rejected.class);
    assertThatThrownBy(() -> service.start("missing.gguf", "ok")).isInstanceOf(Rejected.class);
  }

  @Test
  void aFailingRuntimeCommandEndsTheJobAsFailedWithoutRunningAnythingElse() throws Exception {
    Files.writeString(dir.resolve("small.gguf"), "x");
    LocalWeights service = weights(dir.toString(), "this-command-does-not-exist-kb");

    LocalWeights.Job job = service.start("small.gguf", "Small");

    assertThat(job.name()).isEqualTo("kb-small");
    LocalWeights.Job done = job;
    for (int i = 0; i < 50 && (done.status().equals("queued") || done.status().equals("running")); i++) {
      Thread.sleep(100);
      done = service.job(job.id());
    }
    assertThat(done.status()).isEqualTo("failed");
    assertThat(done.message()).contains("KB_OLLAMA_COMMAND");
  }

  @Test
  void aRemoteRuntimeHostMustBeNamedByTheOperator() {
    assertThatThrownBy(() -> EndpointGuard.check("http://192.0.2.10:11434/v1", "local"))
        .isInstanceOf(EndpointGuard.EndpointRejected.class);

    EndpointGuard.allowRemoteRuntimeHosts(List.of("192.0.2.10"));

    assertThat(EndpointGuard.check("http://192.0.2.10:11434/v1", "local")).isEqualTo("http://192.0.2.10:11434/v1");
    assertThatThrownBy(() -> EndpointGuard.check("http://192.0.2.11:11434/v1", "local"))
        .isInstanceOf(EndpointGuard.EndpointRejected.class);
    assertThatThrownBy(() -> EndpointGuard.check("http://192.0.2.10:11434/v1", "api"))
        .isInstanceOf(EndpointGuard.EndpointRejected.class);
  }
}
