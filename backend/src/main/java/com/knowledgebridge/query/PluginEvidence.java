package com.knowledgebridge.query;

import com.knowledgebridge.auth.KbPrincipal;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.gbrain.Passage;
import com.knowledgebridge.integrations.PluginProfiles;
import com.knowledgebridge.knowledge.KnowledgeRepository;
import com.knowledgebridge.mcp.McpServers;
import com.knowledgebridge.query.RetrievalService.Hit;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;

/**
 * Live evidence from plugins that run through MCP (Notion, Linear, GitHub, the Hugging Face Hub...). Such a plugin syncs
 * nothing into Knowledge, so when a question is tagged with it, its read-only search tool is asked instead, as the person
 * (with their own linked account when they have one). Each piece of text it returns becomes one source of type "plugin",
 * cited like any other; it is never stored and, because a tagged question is never cached, never shown to anyone else.
 */
@Component
public class PluginEvidence {
  private static final int PIECES_PER_PLUGIN = 4;

  private final PluginProfiles profiles;
  private final McpServers servers;

  /** Plain wiring. */
  public PluginEvidence(PluginProfiles profiles, McpServers servers) {
    this.profiles = profiles;
    this.servers = servers;
  }

  /** Live results for the MCP plugins the running question is tagged with, ranked after {@code firstRank - 1}; often empty. */
  public List<Hit> search(KbPrincipal user, String question, int firstRank) {
    SearchScope scope = RetrievalService.SCOPE.get();
    if (scope == null || scope.sources().isEmpty()) return List.of();
    Map<String, String> tagged = profiles.mcpServers(scope.sources().stream().map(SearchScope.Source::provider).distinct().toList());
    List<Hit> out = new ArrayList<>();
    for (Map.Entry<String, String> plugin : tagged.entrySet()) {
      List<McpServers.Found> found = servers.search(user, plugin.getKey(), question, PIECES_PER_PLUGIN);
      for (int i = 0; i < found.size(); i++) {
        out.add(hit(firstRank + out.size(), plugin.getKey(), plugin.getValue(), i, found.get(i).text()));
      }
    }
    return out;
  }

  private static Hit hit(int rank, String server, String pluginName, int index, String text) {
    UUID id = UUID.nameUUIDFromBytes(("plugin:" + server + ":" + index + ":" + text).getBytes(StandardCharsets.UTF_8));
    String title = pluginName + " result " + (index + 1);
    var row = new KnowledgeRepository.Row(id, null, title, null, "plugin", null, false, text, "completed", null, 1, pluginName,
        Instant.now(), null, null, false, null, null);
    return new Hit(rank, row, List.of(new Passage("plugin-" + server, GbrainIndex.SLUG_PREFIX + id, index, text, 1.0)));
  }
}
