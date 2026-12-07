package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;

import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.ingest.Sections;
import com.knowledgebridge.ingest.Sections.Section;
import java.util.List;
import org.junit.jupiter.api.Test;

class SectionsTest {
  @Test
  void headingsBecomeContextPathsAndSmallSiblingsMerge() {
    String md = "# Handbook\n\nIntro text.\n\n## 3. Leave\n\n### 3.2 Parental leave\n\nBirth parents receive 16 weeks.\n\n"
        + "### 3.3 Sick leave\n\nReport before 09:30.\n\n## 4. Travel\n\nBook through the portal.";
    List<Section> sections = Sections.split(md);
    assertThat(sections).extracting(Section::path).containsExactly("Handbook", "Handbook › 3. Leave › 3.2 Parental leave",
        "Handbook › 4. Travel");
    assertThat(sections.get(1).text()).contains("16 weeks").contains("09:30");
    assertThat(sections.get(1).page("Employee Handbook")).startsWith("Employee Handbook › Handbook › 3. Leave › 3.2 Parental leave\n\n");
  }

  @Test
  void pdfPagesAndTranscriptStampsBecomeLocators() {
    List<Section> pdf = Sections.split("## Page 1\n\n" + "Accounts. ".repeat(60) + "\n\n## Page 2\n\n" + "Access reviews. ".repeat(60));
    assertThat(pdf).extracting(Section::locator).containsExactly("page 1", "page 2");
    List<Section> vtt = Sections.split("_Transcript._\n\n[00:00:04] Hello.\n\n[00:01:10] Budget is 85 thousand.");
    assertThat(vtt).hasSize(1);
    assertThat(vtt.get(0).locator()).isEqualTo("at 00:00:04");
    assertThat(vtt.get(0).page("Q3 call")).startsWith("Q3 call (at 00:00:04)\n\n");
  }

  @Test
  void longSectionsAreCutAtParagraphEndsAndNothingIsLost() {
    StringBuilder md = new StringBuilder("## Procedures\n\n");
    for (int i = 0; i < 120; i++) md.append("Step ").append(i).append(" moves pallet ").append(i).append(" to bay Q").append(i).append(".\n\n");
    List<Section> sections = Sections.split(md.toString());
    assertThat(sections.size()).isGreaterThan(1);
    assertThat(sections).allSatisfy(s -> assertThat(s.text().length()).isLessThanOrEqualTo(2400));
    assertThat(sections).allSatisfy(s -> assertThat(s.path()).isEqualTo("Procedures"));
    String joined = String.join("\n\n", sections.stream().map(Section::text).toList());
    for (int i = 0; i < 120; i++) assertThat(joined).contains("bay Q" + i + ".");
  }

  @Test
  void hugeInputsStayWithinTheSectionCap() {
    StringBuilder md = new StringBuilder();
    for (int i = 0; i < 3000; i++) md.append("## Part ").append(i).append("\n\n").append("Text ".repeat(120)).append("\n\n");
    assertThat(Sections.split(md.toString()).size()).isLessThanOrEqualTo(Sections.MAX_SECTIONS);
    assertThat(Sections.split("")).isEmpty();
  }

  @Test
  void sectionPagesMapBackToTheirItem() {
    String id = "11111111-2222-3333-4444-555555555555";
    assertThat(GbrainIndex.sectionId(id, 0)).isEqualTo(id);
    Passage first = new Passage("kb-all", GbrainIndex.slug(id), 1, "t", 1);
    Passage later = new Passage("kb-all", GbrainIndex.slug(GbrainIndex.sectionId(id, 7)), 1, "t", 1);
    assertThat(first.documentId()).isEqualTo(id);
    assertThat(later.documentId()).isEqualTo(id);
    assertThat(later.section()).isEqualTo(7);
    assertThat(first.section()).isZero();
  }
}
