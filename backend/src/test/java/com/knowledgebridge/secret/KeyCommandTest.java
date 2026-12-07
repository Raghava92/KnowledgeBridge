package com.knowledgebridge.secret;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.util.Base64;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** KB_SECRET_KEY_COMMAND, exercised with a tiny Java program standing in for a key service's command-line tool. */
class KeyCommandTest {
  @TempDir Path dir;

  private String java() {
    return ProcessHandle.current().info().command().orElse("java");
  }

  private Path program(String body) throws IOException {
    Path file = dir.resolve("KeyTool.java");
    Files.writeString(file, "public class KeyTool { public static void main(String[] a) { " + body + " } }");
    return file;
  }

  @Test
  void theKeyPrintedByTheCommandBecomesTheCurrentKey() throws IOException {
    byte[] raw = new byte[32];
    new SecureRandom().nextBytes(raw);
    String key = Base64.getEncoder().encodeToString(raw);
    Path tool = program("System.out.println(a[0]);");

    String printed = KeyCommand.run("\"" + java() + "\" \"" + tool + "\" " + key);
    EnvironmentKeyProvider provider = new EnvironmentKeyProvider(printed, null);

    assertThat(printed).isEqualTo(key);
    assertThat(provider.key(provider.currentId())).isPresent();
    assertThat(new SecretCipher(provider).decrypt(new SecretCipher(provider).encrypt("v", "o"), "o")).isEqualTo("v");
  }

  @Test
  void aFailingOrMissingCommandStopsStartupWithoutShowingItsOutput() throws IOException {
    Path failing = program("System.out.println(\"half-a-key\"); System.exit(3);");
    assertThatThrownBy(() -> KeyCommand.run("\"" + java() + "\" \"" + failing + "\""))
        .isInstanceOf(IllegalStateException.class).hasMessage("KB_SECRET_KEY_COMMAND failed");
    assertThatThrownBy(() -> KeyCommand.run("no-such-key-tool-on-this-machine"))
        .isInstanceOf(IllegalStateException.class).hasMessage("KB_SECRET_KEY_COMMAND could not start");
    assertThatThrownBy(() -> KeyCommand.run("  ")).isInstanceOf(IllegalStateException.class);
  }

  @Test
  void quotedArgumentsStayTogether() {
    assertThat(KeyCommand.split("powershell -NoProfile -File \"C:/Program Files/kb/unwrap.ps1\" key.dpapi"))
        .containsExactly("powershell", "-NoProfile", "-File", "C:/Program Files/kb/unwrap.ps1", "key.dpapi");
  }
}
