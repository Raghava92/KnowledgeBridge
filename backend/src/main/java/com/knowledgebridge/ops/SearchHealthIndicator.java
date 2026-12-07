package com.knowledgebridge.ops;

import com.knowledgebridge.access.AccessService;
import com.knowledgebridge.gbrain.GbrainClient;
import java.util.ArrayList;
import java.util.List;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;

/**
 * Search (GBrain in WSL) as part of /actuator/health, so an uptime monitor notices when it is down. Only group
 * identifiers are reported, and only as a count of unreachable groups: no tokens, URLs or error text leave the server.
 */
@Component("search")
public class SearchHealthIndicator implements HealthIndicator {
  private final GbrainClient gbrain;
  private final AccessService access;

  public SearchHealthIndicator(GbrainClient gbrain, AccessService access) {
    this.gbrain = gbrain;
    this.access = access;
  }

  @Override
  public Health health() {
    List<String> down = new ArrayList<>();
    for (String group : access.allGroups()) {
      try {
        gbrain.call(group, "whoami", java.util.Map.of());
      } catch (RuntimeException e) {
        down.add(group);
      }
    }
    return (down.isEmpty() ? Health.up() : Health.down()).withDetail("unreachableGroups", down.size()).build();
  }
}
