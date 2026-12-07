package com.knowledgebridge.secret;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * Fetches the current key-encryption key from a key service by running an operator-chosen command once at startup, so the
 * key itself never sits in an environment variable or a file in plain form. The command must print the 32-byte key as
 * base64 on standard output and exit 0. Recipes (see deploy/keys/README.md):
 *
 * <ul>
 *   <li>Windows DPAPI: {@code powershell -NoProfile -File deploy/keys/dpapi-unwrap.ps1 C:/kb/secret-key.dpapi}
 *   <li>HashiCorp Vault Transit: {@code vault write -field=plaintext transit/decrypt/knowledgebridge ciphertext=vault:v1:...}
 *   <li>AWS KMS: {@code aws kms decrypt --ciphertext-blob fileb://secret-key.enc --query Plaintext --output text}
 *   <li>Azure Key Vault: a script around {@code az keyvault key decrypt} that prints the plaintext as standard base64
 * </ul>
 *
 * <p>The command runs without a shell (arguments split on spaces; double quotes group), its error output is discarded and
 * nothing it prints is logged.
 */
final class KeyCommand {
  private static final long TIMEOUT_SECONDS = 30;
  private static final int MAX_OUTPUT = 4096;

  private KeyCommand() {}

  /** Runs {@code command} and returns what it printed, trimmed. Throws IllegalStateException on any failure. */
  static String run(String command) {
    List<String> args = split(command);
    if (args.isEmpty()) throw new IllegalStateException("KB_SECRET_KEY_COMMAND is empty");
    Process process;
    try {
      process = new ProcessBuilder(args).redirectError(ProcessBuilder.Redirect.DISCARD).start();
    } catch (IOException e) {
      throw new IllegalStateException("KB_SECRET_KEY_COMMAND could not start");
    }
    try (InputStream out = process.getInputStream()) {
      byte[] printed = out.readNBytes(MAX_OUTPUT + 1);
      if (!process.waitFor(TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
        process.destroyForcibly();
        throw new IllegalStateException("KB_SECRET_KEY_COMMAND timed out");
      }
      if (process.exitValue() != 0) throw new IllegalStateException("KB_SECRET_KEY_COMMAND failed");
      if (printed.length > MAX_OUTPUT) throw new IllegalStateException("KB_SECRET_KEY_COMMAND printed too much");
      return new String(printed, StandardCharsets.UTF_8).strip();
    } catch (IOException e) {
      throw new IllegalStateException("KB_SECRET_KEY_COMMAND output unreadable");
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      process.destroyForcibly();
      throw new IllegalStateException("KB_SECRET_KEY_COMMAND interrupted");
    }
  }

  /** Splits on spaces; text in double quotes stays one argument. */
  static List<String> split(String command) {
    List<String> args = new ArrayList<>();
    if (command == null) return args;
    StringBuilder current = new StringBuilder();
    boolean quoted = false;
    boolean any = false;
    for (char c : command.strip().toCharArray()) {
      if (c == '"') {
        quoted = !quoted;
        any = true;
      } else if (Character.isWhitespace(c) && !quoted) {
        if (any) args.add(current.toString());
        current.setLength(0);
        any = false;
      } else {
        current.append(c);
        any = true;
      }
    }
    if (any) args.add(current.toString());
    return args;
  }
}
