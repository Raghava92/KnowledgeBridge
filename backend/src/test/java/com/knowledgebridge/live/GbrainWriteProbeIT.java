package com.knowledgebridge.live;

import com.knowledgebridge.gbrain.GbrainException;
import com.knowledgebridge.gbrain.GbrainIndex;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

/** Live: writes and deletes one probe page in each system group and prints the outcome (diagnoses index_rejected). */
@Tag("live")
@SpringBootTest
@ActiveProfiles("test")
class GbrainWriteProbeIT {
  @Autowired GbrainIndex index;

  @Test
  void probeWrites() {
    for (String group : new String[] {"kb-all", "kb-eng"}) {
      String page = "probe-" + UUID.randomUUID();
      try {
        index.putPage(group, page, "# Probe\n\nA write probe that is deleted at once.", UUID.randomUUID());
        index.deletePage(group, page, UUID.randomUUID());
        System.out.println("PROBE " + group + ": write ok");
      } catch (GbrainException e) {
        System.out.println("PROBE " + group + ": " + e.code() + (e.unavailable() ? " (unavailable)" : " (rejected)"));
      }
    }
  }
}
