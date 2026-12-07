package com.knowledgebridge.media;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.ObjectMapper;

/** Pause and resume: the segments saved so far are read back, and the next run starts after the last one. */
class TranscriptCheckpointTest {
  @TempDir Path work;
  private final ObjectMapper mapper = new ObjectMapper();

  @Test
  void savedSegmentsResumeAfterTheLastOne() throws Exception {
    Path checkpoint = work.resolve("a.resume.jsonl");
    Files.writeString(checkpoint, """
        {"language":"en"}
        {"start":0.0,"end":4.2,"text":"Welcome to the planning call."}
        {"start":4.2,"end":9.75,"speaker":"S1","text":"The migration finishes on Friday."}
        """, StandardCharsets.UTF_8);
    LocalTranscriber.Resume resume = LocalTranscriber.Resume.load(checkpoint, mapper);
    assertThat(resume.language()).isEqualTo("en");
    assertThat(resume.segments()).hasSize(2);
    assertThat(resume.segments().get(1).speaker()).isEqualTo("S1");
    assertThat(resume.offset()).isEqualTo(9.75);
  }

  @Test
  void noCheckpointStartsAtTheBeginning() {
    LocalTranscriber.Resume resume = LocalTranscriber.Resume.load(work.resolve("missing.jsonl"), mapper);
    assertThat(resume.segments()).isEmpty();
    assertThat(resume.offset()).isZero();
    assertThat(LocalTranscriber.Resume.load(null, mapper).offset()).isZero();
  }

  @Test
  void damagedCheckpointIsNotTrusted() throws Exception {
    Path checkpoint = work.resolve("b.resume.jsonl");
    Files.writeString(checkpoint, "{\"start\":0.0,\"end\":4.2,\"text\":\"Welcome\"}\n{\"start\":4.2,\"en", StandardCharsets.UTF_8);
    LocalTranscriber.Resume resume = LocalTranscriber.Resume.load(checkpoint, mapper);
    assertThat(resume.segments()).isEmpty();
    assertThat(resume.offset()).isZero();
  }
}
