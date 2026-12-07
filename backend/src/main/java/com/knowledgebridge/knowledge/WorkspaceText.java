package com.knowledgebridge.knowledge;

import com.knowledgebridge.knowledge.KnowledgeRepository.Attachment;
import java.util.List;

/** The text indexed for a workspace: its notes, then one section per file that parsed successfully. */
public final class WorkspaceText {
  private WorkspaceText() {}

  public static String combine(String notes, List<Attachment> attachments) {
    StringBuilder text = new StringBuilder(notes == null ? "" : notes.strip());
    for (Attachment file : attachments) {
      if (file.errorCode() != null || file.markdown().isBlank()) continue;
      if (text.length() > 0) text.append("\n\n");
      text.append("## ").append(file.name().replace('\n', ' ')).append("\n\n").append(file.markdown().strip());
    }
    return text.toString();
  }
}
