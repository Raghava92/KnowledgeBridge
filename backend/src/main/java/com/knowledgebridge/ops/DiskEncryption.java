package com.knowledgebridge.ops;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Says whether the disk holding uploaded files is encrypted at rest. It reads, never changes, and needs no administrator
 * rights: Windows reads the BitLocker shell property, Linux looks for a dm-crypt (LUKS) layer under the mount, macOS asks
 * fdesetup. When it cannot tell (cloud disks encrypted by the provider are invisible from inside the machine, or the
 * tools are missing) it says "unknown" instead of guessing.
 *
 * <p>Extension points: {@code KB_DISK_ENCRYPTION_DECLARED} records an operator's statement (for example "AWS EBS
 * encryption with KMS") shown as "declared"; a company adds a platform by adding a branch to {@link #probe()}. The
 * PostgreSQL data volume lives elsewhere and must be checked on its own server.
 */
@Service
public class DiskEncryption {
  /** What the check found. {@code state} is encrypted, not-encrypted, declared or unknown. */
  public record Status(String state, String method, String volume, String detail, String checkedAt) {}

  /** Runs a read-only command and returns its standard output, or empty when it failed or is missing. */
  @FunctionalInterface
  public interface Commands {
    /** The command's output when it ran and exited with 0. */
    Optional<String> run(List<String> command);
  }

  private static final Duration CACHE = Duration.ofHours(1);
  private final Path dataDir;
  private final String declared;
  private final String os;
  private final Commands commands;
  private Status cached;

  /** Reads the uploads folder and the operator's declaration from the settings. */
  @Autowired
  public DiskEncryption(@Value("${kb.media.dir:data/media}") String dataDir,
      @Value("${KB_DISK_ENCRYPTION_DECLARED:}") String declared) {
    this(Path.of(dataDir), declared, System.getProperty("os.name", ""), DiskEncryption::exec);
  }

  DiskEncryption(Path dataDir, String declared, String os, Commands commands) {
    this.dataDir = dataDir.toAbsolutePath();
    this.declared = declared == null ? "" : declared.trim();
    this.os = os.toLowerCase(Locale.ROOT);
    this.commands = commands;
  }

  /** The latest result; the platform tools run at most once an hour. */
  public synchronized Status status() {
    if (cached == null || Instant.parse(cached.checkedAt()).isBefore(Instant.now().minus(CACHE))) cached = probe();
    return cached;
  }

  private Status probe() {
    if (!declared.isEmpty()) return status("declared", "operator", dataDir.toString(), declared);
    if (os.contains("windows")) return windows();
    if (os.contains("linux")) return linux();
    if (os.contains("mac")) return mac();
    return status("unknown", "none", dataDir.toString(), "No check for this operating system.");
  }

  private Status windows() {
    String root = dataDir.getRoot() == null ? "" : dataDir.getRoot().toString().replace("\\", "");
    if (!root.matches("[A-Za-z]:")) return status("unknown", "bitlocker", root, "Not a local drive letter.");
    Optional<String> value = commands.run(List.of("powershell", "-NoProfile", "-NonInteractive", "-Command",
        "(New-Object -ComObject Shell.Application).NameSpace('" + root + "').Self.ExtendedProperty('System.Volume.BitLockerProtection')"));
    return bitLocker(root, value.orElse(""));
  }

  /**
   * The shell property is undocumented; 1 (on) and 2 (off) are the widely reported values. Anything else, including
   * encrypting or suspended, is "unknown", so run {@code manage-bde -status} as an administrator to be sure.
   */
  static Status bitLocker(String drive, String value) {
    return switch (value.trim()) {
      case "1" -> status("encrypted", "bitlocker", drive, "BitLocker is on.");
      case "2" -> status("not-encrypted", "bitlocker", drive, "BitLocker is off.");
      default -> status("unknown", "bitlocker", drive,
          "Windows reported '" + value.trim() + "'. Run 'manage-bde -status " + drive + "' as an administrator to confirm.");
    };
  }

  private Status linux() {
    Optional<String> source = commands.run(List.of("findmnt", "-n", "-o", "SOURCE", "--target", dataDir.toString()));
    if (source.isEmpty() || source.get().isBlank()) return status("unknown", "dm-crypt", dataDir.toString(), "findmnt is not available.");
    String device = source.get().trim();
    Optional<String> layers = commands.run(List.of("lsblk", "-s", "-n", "-o", "TYPE", device));
    if (layers.isEmpty()) return status("unknown", "dm-crypt", device, "lsblk could not read the device (a network or overlay disk?).");
    return crypt(device, layers.get());
  }

  /** {@code lsblk -s} lists the device and every layer under it; a "crypt" layer means dm-crypt or LUKS. */
  static Status crypt(String device, String lsblkTypes) {
    boolean encrypted = lsblkTypes.lines().map(String::trim).anyMatch("crypt"::equals);
    return encrypted ? status("encrypted", "dm-crypt", device, "The volume sits on a dm-crypt (LUKS) layer.")
        : status("not-encrypted", "dm-crypt", device, "No dm-crypt layer under this volume. Cloud disks may still be encrypted "
            + "by the provider: set KB_DISK_ENCRYPTION_DECLARED to record that.");
  }

  private Status mac() {
    return fileVault(commands.run(List.of("fdesetup", "status")).orElse(""));
  }

  /** {@code fdesetup status} prints "FileVault is On." or "FileVault is Off.". */
  static Status fileVault(String output) {
    if (output.contains("FileVault is On")) return status("encrypted", "filevault", "/", "FileVault is on.");
    if (output.contains("FileVault is Off")) return status("not-encrypted", "filevault", "/", "FileVault is off.");
    return status("unknown", "filevault", "/", "fdesetup gave no answer.");
  }

  private static Status status(String state, String method, String volume, String detail) {
    return new Status(state, method, volume, detail, Instant.now().toString());
  }

  private static Optional<String> exec(List<String> command) {
    try {
      Process process = new ProcessBuilder(command).redirectErrorStream(false).start();
      process.getOutputStream().close();
      boolean finished = process.waitFor(15, TimeUnit.SECONDS);
      if (!finished) {
        process.destroyForcibly();
        return Optional.empty();
      }
      String out = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
      return process.exitValue() == 0 ? Optional.of(out) : Optional.empty();
    } catch (IOException e) {
      return Optional.empty();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return Optional.empty();
    }
  }
}
