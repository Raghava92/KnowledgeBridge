package com.knowledgebridge.models;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.OpenRouterProperties;
import com.knowledgebridge.secret.SecretCipher;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/** First start only: registers the OpenRouter model from local config so Synthesis keeps working with no setup. */
@Component
@ConditionalOnProperty(name = "kb.models.bootstrap", havingValue = "true", matchIfMissing = true)
public class ModelBootstrap implements ApplicationRunner {
  private static final Logger log = LoggerFactory.getLogger(ModelBootstrap.class);

  private final ModelRepository repository;
  private final ModelService models;
  private final SecretCipher cipher;
  private final OpenRouterProperties openRouter;
  private final ObjectMapper mapper;

  public ModelBootstrap(ModelRepository repository, ModelService models, SecretCipher cipher,
      OpenRouterProperties openRouter, ObjectMapper mapper) {
    this.repository = repository;
    this.models = models;
    this.cipher = cipher;
    this.openRouter = openRouter;
    this.mapper = mapper;
  }

  @Override
  public void run(ApplicationArguments args) {
    if (repository.count() > 0) return;
    String key = openRouter.apiKey();
    String model = openRouter.chatModel();
    if (key == null || key.isBlank() || model == null || model.isBlank() || !cipher.available()) {
      log.info("No models registered; add one on the AI Models page.");
      return;
    }
    var created = models.create(new ModelService.Input(null, "openrouter", "generation", "OpenRouter: " + model, model,
        true, true, null, 0.0, 1500, null, null, 60, null, null, "api", "openai-compatible",
        openRouter.baseUrl(), null, "api-key", null, key));
    models.setPolicy(new ModelService.Policy("manual", null, created.id(), 30, 5, "USD"));
    log.info("Registered the configured OpenRouter model as the default answer model.");
  }
}
