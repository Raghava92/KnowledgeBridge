package com.knowledgebridge.models;

import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.models.ModelService.CatalogEntry;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** The models a signed-in user may pick for Synthesis: enabled generation models available to that role. */
@RestController
@RequestMapping("/api/models")
public class ModelCatalogController {
  private final ModelService models;

  public ModelCatalogController(ModelService models) {
    this.models = models;
  }

  @GetMapping
  List<CatalogEntry> list() {
    return models.catalog(CurrentUser.require().isAdmin());
  }
}
