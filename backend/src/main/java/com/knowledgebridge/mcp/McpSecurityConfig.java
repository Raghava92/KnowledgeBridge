package com.knowledgebridge.mcp;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;

/**
 * The MCP endpoint and the Slack and Teams webhooks are for machine clients: no cookies, no session, no CSRF token (there is no browser session to forge).
 * Each controller authenticates every request itself (a personal access token, a Slack signature or a Teams HMAC), so
 * the chain only lets requests in.
 */
@Configuration
public class McpSecurityConfig {
  @Bean
  @Order(1)
  SecurityFilterChain mcpChain(HttpSecurity http) throws Exception {
    http.securityMatcher("/mcp", "/api/v1/**", "/api/bridge/slack/**", "/api/bridge/teams/**")
        .csrf(csrf -> csrf.disable())
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .requestCache(cache -> cache.disable())
        .authorizeHttpRequests(auth -> auth.anyRequest().permitAll());
    return http.build();
  }
}
