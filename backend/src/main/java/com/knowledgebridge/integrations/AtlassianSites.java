package com.knowledgebridge.integrations;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** The Atlassian cloud site a token may use, shared by the Confluence and Jira plugins (one Atlassian app registration). */
final class AtlassianSites {
  private AtlassianSites() {}

  /**
   * The first accessible resource whose scopes mention {@code product} ("confluence" or "jira"), else the first resource.
   * Its {@code id} is the cloud id in api.atlassian.com/ex/{product}/{cloudId} calls. Throws ProviderError("not-found").
   */
  static JsonNode resource(ObjectMapper mapper, String api, String token, String product) {
    JsonNode resources = ApiHttp.getJson(mapper, api + "/oauth/token/accessible-resources", ApiHttp.bearer(token));
    for (JsonNode resource : resources) {
      for (JsonNode scope : resource.path("scopes")) {
        if (scope.asText().contains(product)) return resource;
      }
    }
    if (resources.isArray() && resources.size() > 0) return resources.get(0);
    throw new ProviderError("not-found");
  }
}
