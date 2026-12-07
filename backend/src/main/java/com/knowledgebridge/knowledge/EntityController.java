package com.knowledgebridge.knowledge;

import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.knowledge.EntityService.SourceEntity;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Wire shape follows frontend/src/domain/entities.ts entitySchema. */
@RestController
@RequestMapping("/api/entities")
public class EntityController {
  private final EntityService entities;
  private final FolderService folders;

  public EntityController(EntityService entities, FolderService folders) {
    this.entities = entities;
    this.folders = folders;
  }

  /** Every entity the caller can tag a question with (# in the chat box). */
  @GetMapping
  List<EntityService.Choice> choices() {
    return entities.choices(CurrentUser.require(), folders);
  }

  @GetMapping("/source/{id}")
  List<SourceEntity> forSource(@PathVariable String id) {
    return entities.forSource(CurrentUser.require(), id);
  }
}
