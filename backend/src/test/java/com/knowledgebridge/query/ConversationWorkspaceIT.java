package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import com.knowledgebridge.auth.KbPrincipal;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

/** The workspace summary behind "Hi" and "What's new?" replies runs for administrators and members alike. */
@SpringBootTest
@ActiveProfiles("test")
class ConversationWorkspaceIT {
  @Autowired ConversationReplies replies;

  @Test
  void administratorsAndMembersBothGetTheWorkspaceSummary() {
    for (String role : new String[] {"ADMIN", "USER"}) {
      // -1 items is the "could not be read" marker.
      assertThat(replies.workspace(new KbPrincipal(1, "a@b.c", "A", role, "x")).items()).as(role).isNotNegative();
    }
  }
}
