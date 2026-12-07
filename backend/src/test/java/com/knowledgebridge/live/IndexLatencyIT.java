package com.knowledgebridge.live;

import com.knowledgebridge.gbrain.GbrainIndex;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

/**
 * Live: measures what indexing and Trash cost against the real GBrain, call by call. An item with n sections costs n
 * page writes to index and n deletes plus one probe to trash, all one after another.
 */
@Tag("live")
@SpringBootTest
@ActiveProfiles("test")
class IndexLatencyIT {
  @Autowired GbrainIndex index;

  @Test
  void timeWritesAndDeletes() {
    String group = "kb-all";
    String item = "latency-" + UUID.randomUUID();
    int sections = 6;
    String body = "Travel policy. Hotels are capped at 180 euros per night in Europe. ".repeat(40);
    long[] writes = new long[sections];
    for (int n = 0; n < sections; n++) {
      long start = System.nanoTime();
      index.putPage(group, GbrainIndex.sectionId(item, n), "# Latency probe › Part " + n + "\n\n" + body, UUID.randomUUID());
      writes[n] = (System.nanoTime() - start) / 1_000_000;
    }
    long start = System.nanoTime();
    index.deletePage(group, item, UUID.randomUUID());
    long delete = (System.nanoTime() - start) / 1_000_000;
    System.out.println("LATENCY writes ms " + java.util.Arrays.toString(writes) + " total "
        + java.util.Arrays.stream(writes).sum() + "; delete all " + sections + " sections ms " + delete);
  }
}
