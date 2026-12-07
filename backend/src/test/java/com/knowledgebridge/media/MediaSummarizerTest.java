package com.knowledgebridge.media;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.ObjectMapper;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

class MediaSummarizerTest {
  private final ObjectMapper mapper = new ObjectMapper();

  @Test
  void rendersSummaryActionItemsAndTranscriptHeadingAndEscapesHtml() throws Exception {
    String out = MediaSummarizer.render(mapper.readTree(
        "{\"summary\":\"The team agreed to ship <b>Friday</b>.\",\"actionItems\":[\"Tom: announce freeze\",\" \"]}"));
    assertThat(out).isEqualTo("## Summary (AI)\n\nThe team agreed to ship &lt;b>Friday&lt;/b>.\n\n### Action items\n\n"
        + "- Tom: announce freeze\n\n## Transcript\n\n");
  }

  @Test
  void emptySummaryOrMissingModelMeansNoSection() throws Exception {
    assertThat(MediaSummarizer.render(mapper.readTree("{\"summary\":\" \",\"actionItems\":[]}"))).isEmpty();
    StaticListableBeanFactory none = new StaticListableBeanFactory();
    MediaSummarizer summarizer = new MediaSummarizer(none.getBeanProvider(com.knowledgebridge.models.ModelService.class),
        none.getBeanProvider(com.knowledgebridge.ai.LlmRouter.class), none.getBeanProvider(com.knowledgebridge.query.ClassificationGate.class),
        mapper, true);
    assertThat(summarizer.summarize(UUID.randomUUID(), "[00:00:01] hello")).isEmpty();
  }
}
