package com.knowledgebridge.ai;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("kb.openrouter")
public record OpenRouterProperties(String baseUrl, String apiKey, String chatModel) {}
