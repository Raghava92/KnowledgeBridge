package com.knowledgebridge.ops;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledOnOs;
import org.junit.jupiter.api.condition.OS;

class DiskEncryptionTest {
  @Test
  void bitLockerOnlyTrustsTheWidelyReportedValues() {
    assertThat(DiskEncryption.bitLocker("C:", "1\r\n").state()).isEqualTo("encrypted");
    assertThat(DiskEncryption.bitLocker("C:", "2").state()).isEqualTo("not-encrypted");
    assertThat(DiskEncryption.bitLocker("C:", "0").state()).isEqualTo("unknown");
    assertThat(DiskEncryption.bitLocker("C:", "").detail()).contains("manage-bde -status C:");
  }

  @Test
  void linuxLooksForACryptLayerUnderTheMount() {
    assertThat(DiskEncryption.crypt("/dev/mapper/luks-1", "crypt\npart\ndisk\n").state()).isEqualTo("encrypted");
    assertThat(DiskEncryption.crypt("/dev/sda2", "part\ndisk\n").state()).isEqualTo("not-encrypted");
  }

  @Test
  void macReadsFdesetup() {
    assertThat(DiskEncryption.fileVault("FileVault is On.\n").state()).isEqualTo("encrypted");
    assertThat(DiskEncryption.fileVault("FileVault is Off.\n").state()).isEqualTo("not-encrypted");
    assertThat(DiskEncryption.fileVault("").state()).isEqualTo("unknown");
  }

  @Test
  void theOperatorsDeclarationWinsAndNothingRuns() {
    List<List<String>> ran = new ArrayList<>();
    DiskEncryption check = new DiskEncryption(Path.of("data"), "AWS EBS encryption with KMS", "Linux", command -> {
      ran.add(command);
      return Optional.empty();
    });

    assertThat(check.status().state()).isEqualTo("declared");
    assertThat(check.status().detail()).isEqualTo("AWS EBS encryption with KMS");
    assertThat(ran).isEmpty();
  }

  @Test
  void missingToolsGiveUnknownAndTheResultIsCached() {
    List<List<String>> ran = new ArrayList<>();
    DiskEncryption check = new DiskEncryption(Path.of("data"), "", "Linux", command -> {
      ran.add(command);
      return Optional.empty();
    });

    assertThat(check.status().state()).isEqualTo("unknown");
    check.status();
    assertThat(ran).hasSize(1);
  }

  @Test
  @EnabledOnOs(OS.WINDOWS)
  void windowsAsksAboutTheDriveHoldingTheFiles() {
    List<List<String>> ran = new ArrayList<>();
    DiskEncryption check = new DiskEncryption(Path.of("C:/kb/data"), "", "Windows 11", command -> {
      ran.add(command);
      return Optional.of("1");
    });

    assertThat(check.status().state()).isEqualTo("encrypted");
    assertThat(ran.get(0).get(ran.get(0).size() - 1)).contains("NameSpace('C:')");
  }

  @Test
  @EnabledOnOs(OS.WINDOWS)
  void theRealWindowsCheckAnswersWithoutAdministratorRights() {
    DiskEncryption.Status status = new DiskEncryption("data/media", "").status();

    assertThat(status.method()).isEqualTo("bitlocker");
    assertThat(status.state()).isIn("encrypted", "not-encrypted", "unknown");
    System.out.println("Live disk check on this machine: " + status.state() + " - " + status.detail());
  }
}
