package com.knowledgebridge.mcp;

import tools.jackson.databind.JsonNode;
import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.auth.CurrentUser;
import com.knowledgebridge.auth.KbPrincipal;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Personal access tokens, attached MCP servers (admin), tools people may use, and approvals of data-changing calls. */
@RestController
public class McpController {
  /** Body of a new token. */
  public record TokenInput(String name, Integer days) {}

  /** Body of a server save; {@code secret} null keeps the stored one, "" removes it. */
  public record ServerInput(String url, String secret, List<String> groups, List<String> allowedTools, Boolean enabled) {}

  private final ApiTokens tokens;
  private final McpServers servers;
  private final AccessService access;

  /** Plain wiring. */
  public McpController(ApiTokens tokens, McpServers servers, AccessService access) {
    this.tokens = tokens;
    this.servers = servers;
    this.access = access;
  }

  @GetMapping("/api/me/tokens")
  List<ApiTokens.View> myTokens() {
    return tokens.list(CurrentUser.require().id());
  }

  @PostMapping("/api/me/tokens")
  ResponseEntity<ApiTokens.Created> createToken(@RequestBody TokenInput input) {
    KbPrincipal user = CurrentUser.require();
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(tokens.create(user, input.name(), input.days() == null ? 90 : input.days()));
  }

  @DeleteMapping("/api/me/tokens/{id}")
  ResponseEntity<Void> revokeToken(@PathVariable long id) {
    tokens.revoke(CurrentUser.require().id(), id);
    return ResponseEntity.noContent().build();
  }

  private KbPrincipal admin() {
    KbPrincipal user = CurrentUser.require();
    access.requireAdmin(user);
    return user;
  }

  @GetMapping("/api/admin/mcp/servers")
  List<McpServers.View> list() {
    admin();
    return servers.list();
  }

  @PutMapping("/api/admin/mcp/servers/{name}")
  McpServers.View save(@PathVariable String name, @RequestBody ServerInput input) {
    return servers.save(admin(), name, input.url(), input.secret(), input.groups(), input.allowedTools(),
        input.enabled() == null || input.enabled());
  }

  @DeleteMapping("/api/admin/mcp/servers/{name}")
  ResponseEntity<Void> remove(@PathVariable String name) {
    servers.remove(admin(), name);
    return ResponseEntity.noContent().build();
  }

  @PostMapping("/api/admin/mcp/servers/{name}/test")
  List<McpServers.Tool> test(@PathVariable String name) {
    return servers.test(admin(), name);
  }

  @GetMapping("/api/admin/mcp/approvals")
  List<McpServers.Approval> pending() {
    return servers.approvals(admin(), true);
  }

  @PostMapping("/api/admin/mcp/approvals/{id}/approve")
  McpServers.Approval approve(@PathVariable UUID id) {
    return servers.decide(admin(), id, true);
  }

  @PostMapping("/api/admin/mcp/approvals/{id}/reject")
  McpServers.Approval reject(@PathVariable UUID id) {
    return servers.decide(admin(), id, false);
  }

  @GetMapping("/api/mcp/tools")
  List<McpServers.Tool> tools() {
    return servers.toolsFor(CurrentUser.require());
  }

  @PostMapping("/api/mcp/tools/{server}/{tool}")
  McpServers.Approval call(@PathVariable String server, @PathVariable String tool, @RequestBody(required = false) JsonNode arguments) {
    return servers.call(CurrentUser.require(), server, tool, arguments);
  }

  @GetMapping("/api/mcp/requests")
  List<McpServers.Approval> myRequests() {
    return servers.approvals(CurrentUser.require(), false);
  }
}
