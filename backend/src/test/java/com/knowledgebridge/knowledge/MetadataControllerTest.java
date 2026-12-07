package com.knowledgebridge.knowledge;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class MetadataControllerTest {
  @Test
  void readableChangesRollUpEveryFolderWithoutUsingHiddenDescendants() {
    UUID root = UUID.randomUUID(), middle = UUID.randomUUID(), leaf = UUID.randomUUID(), hidden = UUID.randomUUID();
    UUID item = UUID.randomUUID(), privateItem = UUID.randomUUID();
    var tree = Map.of(root, folder(root, null), middle, folder(middle, root), leaf, folder(leaf, middle),
        hidden, folder(hidden, root));
    var changed = MetadataController.rollUpActivity(tree, Set.of(root, middle, leaf),
        Map.of(item, leaf, privateItem, hidden), Map.of(root.toString(), "2026-11-01T12:00:00Z"),
        Map.of(item.toString(), "2026-11-23T17:12:00.956Z", privateItem.toString(), "2026-11-24T08:00:00Z"));
    assertThat(changed).containsOnlyKeys(root.toString(), middle.toString(), leaf.toString());
    assertThat(changed.values()).containsOnly("2026-11-23T17:12:00.956Z");
  }

  private static FolderService.Folder folder(UUID id, UUID parent) {
    return new FolderService.Folder(id, parent, id.toString(), "", List.of());
  }
}
