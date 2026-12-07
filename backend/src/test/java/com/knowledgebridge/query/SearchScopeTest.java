package com.knowledgebridge.query;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** The @-tag scope: folders, whole plugins and single plugin sources, and nothing else. */
class SearchScopeTest {
  private final UUID hr = UUID.randomUUID();
  private final UUID other = UUID.randomUUID();
  private final SearchScope scope = new SearchScope(Set.of(hr),
      List.of(new SearchScope.Source("slack", "#general"), new SearchScope.Source("teams", null)));

  @Test
  void keepsItemsFromTaggedFoldersAndSources() {
    assertThat(scope.contains(new SearchScope.Placement(hr, null, null))).isTrue();
    assertThat(scope.contains(new SearchScope.Placement(null, "slack", "#general:2026-11-01"))).isTrue();
    assertThat(scope.contains(new SearchScope.Placement(null, "teams", "Engineering/General:42"))).isTrue();
  }

  @Test
  void leavesEverythingElseOut() {
    assertThat(scope.contains(new SearchScope.Placement(other, null, null))).isFalse();
    assertThat(scope.contains(new SearchScope.Placement(null, "slack", "#random:2026-11-01"))).isFalse();
    // A channel name that only starts like the tagged one is a different channel.
    assertThat(scope.contains(new SearchScope.Placement(null, "slack", "#general-chat:1"))).isFalse();
    assertThat(scope.contains(new SearchScope.Placement(null, "gmail", "inbox:1"))).isFalse();
    assertThat(scope.contains(null)).isFalse();
  }

  @Test
  void theSqlFormMatchesTheSameItemsAndEscapesWildcards() {
    SearchScope.Sql sql = new SearchScope(Set.of(), List.of(new SearchScope.Source("slack", "#ops_100%"))).sql();
    assertThat(sql.condition()).contains("d.external_provider = :scope_p0").contains("d.external_key LIKE :scope_s0");
    assertThat(sql.params()).anySatisfy(param -> assertThat(param[1]).isEqualTo("#ops\\_100\\%:%"));
    assertThat(new SearchScope(Set.of(), List.of()).sql().condition()).isEqualTo("FALSE");
  }
}
