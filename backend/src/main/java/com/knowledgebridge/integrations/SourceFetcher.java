package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import java.util.List;
import java.util.function.Supplier;

/**
 * What one plugin provider contributes to the sync engine: how to name its sources and how to list their items. The
 * engine owns everything else (which group, what to create, update or remove, trash, failures). Implementations call only
 * their provider's documented API, size-cap what they read, and report problems as {@link ProviderError}.
 */
public interface SourceFetcher {
  /** One piece of knowledge. {@code text} is fetched only when the engine sees the version changed. */
  record Item(String id, String title, String description, String version, Supplier<String> text) {}

  String provider();

  /** The form people type in the plugin's source list is checked here before anything is called. */
  boolean validSource(String source);

  default String normalize(String source) {
    return source.strip();
  }

  /** Lists the items of one source (at most a bounded number). Throws ProviderError. */
  List<Item> list(String token, String source);

  /**
   * A cheap value that changes whenever anything in the source changes (for a repository, the commit at the head of its
   * branch), so an unchanged source need not be listed again. Null when the provider has no such value. Throws ProviderError.
   */
  default String fingerprint(String token, String source) {
    return null;
  }

  /**
   * S8: the hosts a sync of {@code source} may call; every other host is refused. Each provider names its own API host;
   * null (only for a provider that cannot know its hosts in advance) leaves the call unrestricted.
   */
  java.util.Set<String> hosts(String source);

  /** The host of a base URL, for {@link #hosts}. */
  static String hostOf(String url) {
    String host = java.net.URI.create(url).getHost();
    return host == null ? "" : host;
  }

  /** A short account label for the connection page; null when it cannot be determined. */
  String accountLabel(String token, JsonNode tokenResponse);
}
