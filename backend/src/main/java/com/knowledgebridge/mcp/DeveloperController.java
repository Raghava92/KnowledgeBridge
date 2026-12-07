package com.knowledgebridge.mcp;

import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * What the Developers tab (Plugins) needs to show how other apps reach KnowledgeBridge: whether the REST API and the MCP server
 * are on, the call limit, and the public address to put in examples. Any signed-in person may read it; nothing here is secret.
 */
@RestController
public class DeveloperController {
  private final boolean apiEnabled;
  private final boolean mcpEnabled;
  private final String publicUrl;

  /** The switches are KB_PUBLIC_API_ENABLED and KB_MCP_SERVER_ENABLED; the address is KB_PUBLIC_URL. */
  public DeveloperController(@Value("${kb.api.enabled:false}") boolean apiEnabled,
      @Value("${kb.mcp.server-enabled:false}") boolean mcpEnabled,
      @Value("${KB_PUBLIC_URL:http://localhost:5173}") String publicUrl) {
    this.apiEnabled = apiEnabled;
    this.mcpEnabled = mcpEnabled;
    this.publicUrl = publicUrl.replaceAll("/+$", "");
  }

  @GetMapping("/api/developer")
  Map<String, Object> status() {
    return Map.of("apiEnabled", apiEnabled, "mcpEnabled", mcpEnabled, "perMinute", KnowledgeApi.PER_MINUTE, "publicUrl", publicUrl);
  }
}
