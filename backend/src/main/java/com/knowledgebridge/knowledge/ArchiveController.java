package com.knowledgebridge.knowledge;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.auth.CurrentUser;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

/**
 * Opens an archive the browser cannot read itself (7z, tar.xz, tar.bz2) and sends its files back as a ZIP. Nothing is
 * stored: the upload screen then adds the files one by one, as it does for a chosen folder. Administrators only, like
 * every other way of adding knowledge.
 */
@RestController
@RequestMapping("/api/knowledge/archives")
class ArchiveController {
  private static final MediaType ZIP = MediaType.parseMediaType("application/zip");
  private final AccessService access;

  ArchiveController(AccessService access) {
    this.access = access;
  }

  @PostMapping("/expand")
  ResponseEntity<StreamingResponseBody> expand(@RequestParam MultipartFile file) throws IOException {
    access.requireAdmin(CurrentUser.require());
    if (file.isEmpty()) throw new Rejected("archive-empty");
    if (ArchiveExpander.kind(file.getOriginalFilename()) == null) throw new Rejected("archive-unsupported");
    Path archive = Files.createTempFile("kb-archive-", ".bin");
    Path zip = Files.createTempFile("kb-expanded-", ".zip");
    try {
      file.transferTo(archive);
      ArchiveExpander.toZip(archive, file.getOriginalFilename(), zip);
    } catch (IOException | RuntimeException e) {
      Files.deleteIfExists(zip);
      throw e;
    } finally {
      Files.deleteIfExists(archive);
    }
    long size = Files.size(zip);
    StreamingResponseBody body = out -> {
      try (InputStream in = Files.newInputStream(zip)) {
        in.transferTo(out);
      } finally {
        Files.deleteIfExists(zip);
      }
    };
    return ResponseEntity.ok().contentType(ZIP).contentLength(size).body(body);
  }
}
