package com.knowledgebridge.knowledge;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Paged, ranked search of the library with excerpts; anyone signed in, within the groups they may read. */
@RestController
@RequestMapping("/api/knowledge/search")
public class KnowledgeSearchController {
  private final KnowledgeSearch search;
  private final AccessService access;

  public KnowledgeSearchController(KnowledgeSearch search, AccessService access) {
    this.search = search;
    this.access = access;
  }

  /** {@code q} empty lists the newest documents; {@code page} counts from 0; {@code size} is at most 100. */
  @GetMapping
  KnowledgeSearch.Page search(@RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "25") int size) {
    KbPrincipal user = CurrentUser.require();
    return search.search(access.permittedSources(user), user.isAdmin(), q, page, size);
  }
}
