package com.knowledgebridge.gbrain;

import java.util.Map;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** GBrain tokens are scoped by write source, so each access group has its own token. */
@ConfigurationProperties("kb.gbrain")
public record GbrainProperties(String url, Map<String, String> tokens) {}
