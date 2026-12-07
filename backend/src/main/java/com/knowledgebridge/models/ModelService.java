package com.knowledgebridge.models;

import com.fasterxml.jackson.annotation.JsonInclude;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.ai.EndpointGuard;
import com.knowledgebridge.appearance.AppearanceService;
import com.knowledgebridge.ai.LlmClient;
import com.knowledgebridge.ai.LlmRouter;
import com.knowledgebridge.models.ModelRepository.Row;
import com.knowledgebridge.secret.SecretCipher;
import com.knowledgebridge.web.UnavailableException;
import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Model registry. Keys arrive only in {@link Input#apiKey()}, are encrypted before they touch the database and are
 * decrypted only inside {@link #resolve} / {@link #test} for the length of one call, and by {@link #keyHint} for its last
 * four characters. No response carries a key.
 */
@Service
public class ModelService {
  private static final Logger log = LoggerFactory.getLogger(ModelService.class);
  private static final Set<String> PROVIDERS = Set.of("openrouter", "huggingface", "ollama", "openai", "anthropic", "gemini", "other");
  private static final Pattern PROVIDER_MODEL = Pattern.compile("^[^\\s\\p{Cntrl}]{1,200}$");
  private static final Map<String, Object> PING_SCHEMA = Map.of("type", "object", "additionalProperties", false,
      "required", List.of("ok"), "properties", Map.of("ok", Map.of("type", "boolean")));
  static final String POLICY_KEY = "default_model_policy";

  /** A 400 whose code the SPA understands ("validation", "credential-required"). */
  public static class Invalid extends RuntimeException {
    private final String code;

    public Invalid(String code, String reason) {
      super(reason, null, false, false);
      this.code = code;
    }

    public String code() {
      return code;
    }
  }

  public record Input(String id, String provider, String purpose, String name, String providerModel, Boolean enabled,
      Boolean availableToUsers, JsonNode pricing, Double temperature, Integer maxOutputTokens, Integer contextWindow,
      Double topP, Integer timeoutSeconds, Boolean streaming, Boolean structuredOutput, String hosting,
      String protocol, String endpoint, String deploymentRef, String authentication, String adapterId, String apiKey) {
    @Override
    public String toString() {
      return "Input[" + name + "]"; // the key must never reach a log line
    }
  }

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record Managed(String id, String provider, String purpose, String name, String providerModel, boolean enabled,
      boolean availableToUsers, JsonNode pricing, double temperature, int maxOutputTokens, Integer contextWindow,
      Double topP, Integer timeoutSeconds, Boolean streaming, Boolean structuredOutput, String hosting,
      String protocol, String endpoint, String deploymentRef, String authentication, String adapterId,
      boolean credentialConfigured, String status, String icon, String keyHint) {}

  @JsonInclude(JsonInclude.Include.NON_NULL)
  public record CatalogEntry(String id, String name, String hosting, JsonNode pricing, Boolean isDefault,
      @JsonInclude(JsonInclude.Include.NON_NULL) String provider, @JsonInclude(JsonInclude.Include.NON_NULL) String icon) {}

  public record Policy(String strategy, @JsonInclude(JsonInclude.Include.NON_NULL) String selectionCategory, String modelId, int lookbackDays, int minimumSamples,
      String currency) {}

  public record Selected(UUID id, String name, LlmClient.Target target, JsonNode pricing, String provider) {
    public Selected(UUID id, String name, LlmClient.Target target) {
      this(id, name, target, null, null);
    }
  }

  private final ModelRepository repository;
  private final SecretCipher cipher;
  private final LlmRouter router;
  private final ObjectMapper mapper;
  private final AppearanceService appearance;
  private ModelHealth health = new ModelHealth();

  /** The shared circuit breaker; unit tests that build the service by hand keep a private one. */
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  void setHealth(ModelHealth health) {
    this.health = health;
  }

  public ModelService(ModelRepository repository, SecretCipher cipher, LlmRouter router, ObjectMapper mapper,
      AppearanceService appearance) {
    this.repository = repository;
    this.appearance = appearance;
    this.cipher = cipher;
    this.router = router;
    this.mapper = mapper;
  }

  // ---- reading -----------------------------------------------------------------------------------------------

  public List<Managed> list() {
    Map<String, AppearanceService.Look> looks = appearance.all(AppearanceService.Kind.MODEL);
    return repository.list().stream().map(r -> view(r, looks)).toList();
  }

  private Managed view(Row r, Map<String, AppearanceService.Look> looks) {
    return new Managed(r.id().toString(), r.provider(), r.purpose(), r.name(), r.providerModel(), r.enabled(),
        r.availableToUsers(), pricing(r.pricingJson()), r.temperature(), r.maxOutputTokens(), r.contextWindow(), r.topP(),
        r.timeoutSeconds(), r.streaming(), r.structuredOutput(), r.hosting(), r.protocol(), r.endpoint(),
        r.deploymentRef(), r.authentication(), r.adapterId(), r.hasKey(), r.status(), icon(looks, r), r.hasKey() ? keyHint(r.id()) : null);
  }

  /**
   * How a saved key is shown to administrators: its last four characters behind dots ("•••• 3f9a"), so they can tell it is
   * set and which key it is without the key ever leaving the server. "unreadable" when the stored key cannot be decrypted
   * (the server's secret changed), so the admin knows to enter it again.
   */
  private String keyHint(UUID id) {
    try {
      String key = cipher.decrypt(repository.keyBlob(id).orElseThrow(SecretCipher.SecretException::new), id.toString());
      return key.length() < 12 ? "••••" : "•••• " + key.substring(key.length() - 4);
    } catch (RuntimeException e) {
      return "unreadable";
    }
  }

  private JsonNode pricing(String json) {
    try {
      return json == null ? null : mapper.readTree(json);
    } catch (JacksonException e) {
      return null;
    }
  }

  /** What a signed-in user may choose from. */
  public List<CatalogEntry> catalog(boolean admin) {
    String defaultId = defaultModelId().orElse(null);
    Map<String, AppearanceService.Look> looks = appearance.all(AppearanceService.Kind.MODEL);
    return repository.list().stream().filter(r -> usable(r, admin))
        .map(r -> new CatalogEntry(r.id().toString(), r.name(), r.hosting(), pricing(r.pricingJson()),
            r.id().toString().equals(defaultId) ? Boolean.TRUE : null, r.provider(), icon(looks, r))).toList();
  }

  private static String icon(Map<String, AppearanceService.Look> looks, Row r) {
    AppearanceService.Look look = looks.get(r.id().toString());
    return look == null ? null : look.icon();
  }

  private static boolean usable(Row r, boolean admin) {
    return r.enabled() && "generation".equals(r.purpose()) && (admin || r.availableToUsers());
  }

  // ---- writing -----------------------------------------------------------------------------------------------

  /** Fills in rates the provider publishes; absent in unit tests. */
  private PricingService rates;

  @org.springframework.beans.factory.annotation.Autowired(required = false)
  @org.springframework.context.annotation.Lazy
  void setRates(PricingService rates) {
    this.rates = rates;
  }

  public Managed create(Input in) {
    Row row = validated(UUID.randomUUID(), in, null);
    boolean keyed = "api-key".equals(row.authentication());
    if (keyed && blank(in.apiKey())) throw new Invalid("validation", "api-key-required");
    byte[] encrypted = keyed ? encrypt(in.apiKey(), row.id()) : null;
    repository.insert(row, encrypted);
    if (rates != null && row.pricingJson() == null) rates.fillMissingLater(row.id());
    return view(repository.find(row.id()).orElseThrow(), appearance.all(AppearanceService.Kind.MODEL));
  }

  public Managed update(UUID id, Input in) {
    Row existing = repository.find(id).orElseThrow(com.knowledgebridge.web.NotFoundException::new);
    Row row = validated(id, in, existing);
    boolean keyed = "api-key".equals(row.authentication());
    byte[] encrypted = null;
    if (keyed && !blank(in.apiKey())) {
      encrypted = encrypt(in.apiKey(), id);
    } else if (keyed && existing.hasKey() && redirectsCredential(existing, row)) {
      // A stored key must never be sent to a different host or protocol than the one it was entered for.
      throw new Invalid("credential-required", "re-enter-key");
    } else if (keyed && !existing.hasKey()) {
      throw new Invalid("validation", "api-key-required");
    }
    repository.update(row, encrypted);
    if (!keyed && existing.hasKey()) repository.clearKey(id);
    if (rates != null && row.pricingJson() == null) rates.fillMissingLater(id);
    return view(repository.find(id).orElseThrow(), appearance.all(AppearanceService.Kind.MODEL));
  }

  public List<ModelRepository.Trashed> trashed() {
    return repository.trashed();
  }

  public void restore(UUID id) {
    if (!repository.restore(id)) throw new com.knowledgebridge.web.NotFoundException();
  }

  public void purge(UUID id) {
    if (!repository.purge(id)) throw new com.knowledgebridge.web.NotFoundException();
  }

  /** The menu order: every configured model exactly once. */
  public List<Managed> reorder(List<UUID> ids) {
    List<UUID> current = repository.list().stream().map(Row::id).toList();
    if (ids == null || ids.size() != current.size() || !new java.util.HashSet<>(ids).equals(new java.util.HashSet<>(current))) {
      throw new Invalid("validation", "order");
    }
    repository.setPositions(ids);
    return list();
  }

  /** Moves a model to Trash: hidden and disabled, restorable until deleted permanently. */
  public void remove(UUID id) {
    repository.find(id).orElseThrow(com.knowledgebridge.web.NotFoundException::new);
    repository.trash(id);
    Policy policy = policy();
    if (id.toString().equals(policy.modelId())) repository.deleteSetting(POLICY_KEY);
  }

  public Managed setEnabled(UUID id, boolean enabled) {
    repository.find(id).orElseThrow(com.knowledgebridge.web.NotFoundException::new);
    repository.setEnabled(id, enabled);
    return view(repository.find(id).orElseThrow(), appearance.all(AppearanceService.Kind.MODEL));
  }

  private byte[] encrypt(String key, UUID id) {
    if (!cipher.available()) throw new UnavailableException("Secret storage is not configured", null);
    if (key.strip().length() > 10_000) throw new Invalid("validation", "api-key-too-long");
    return cipher.encrypt(key.strip(), id.toString());
  }

  private static boolean redirectsCredential(Row before, Row after) {
    return !before.protocol().equals(after.protocol())
        || !host(before.endpoint()).equalsIgnoreCase(host(after.endpoint()));
  }

  private static String host(String endpoint) {
    try {
      return endpoint == null ? "" : String.valueOf(URI.create(endpoint).getHost());
    } catch (IllegalArgumentException e) {
      return "";
    }
  }

  private Row validated(UUID id, Input in, Row existing) {
    String name = in.name() == null ? "" : in.name().strip();
    if (name.isEmpty() || name.length() > 120) throw new Invalid("validation", "name");
    String provider = in.provider() == null ? "other" : in.provider();
    if (!PROVIDERS.contains(provider)) throw new Invalid("validation", "provider");
    String purpose = in.purpose() == null ? "generation" : in.purpose();
    if (!"generation".equals(purpose)) throw new Invalid("validation", "embedding-models-are-configured-in-gbrain");
    String providerModel = in.providerModel() == null ? "" : in.providerModel().strip();
    if (!PROVIDER_MODEL.matcher(providerModel).matches()) throw new Invalid("validation", "provider-model");
    String hosting = in.hosting();
    if (!"api".equals(hosting) && !"local".equals(hosting)) throw new Invalid("validation", "hosting");
    String protocol = in.protocol();
    if (protocol == null || !LlmRouter.SUPPORTED_PROTOCOLS.contains(protocol)) throw new Invalid("validation", "protocol-not-supported");
    String endpoint;
    try {
      endpoint = EndpointGuard.check(in.endpoint(), hosting);
    } catch (EndpointGuard.EndpointRejected e) {
      throw new Invalid("validation", "endpoint-" + e.getMessage());
    }
    String authentication = in.authentication() != null ? in.authentication() : "api".equals(hosting) ? "api-key" : "none";
    if (!"api-key".equals(authentication) && !"none".equals(authentication)) throw new Invalid("validation", "authentication");
    if ("none".equals(authentication) && !blank(in.apiKey())) throw new Invalid("validation", "api-key-not-used");
    if ("api-key".equals(authentication) && !endpoint.startsWith("https://")) throw new Invalid("validation", "authenticated-connections-need-https");
    double temperature = in.temperature() == null ? 0 : in.temperature();
    if (!(temperature >= 0 && temperature <= 2)) throw new Invalid("validation", "temperature");
    int maxOutput = in.maxOutputTokens() == null ? 1500 : in.maxOutputTokens();
    if (maxOutput < 128 || maxOutput > 1_048_576) throw new Invalid("validation", "max-output-tokens");
    if (in.contextWindow() != null && (in.contextWindow() < 128 || in.contextWindow() > 2_097_152 || maxOutput > in.contextWindow())) {
      throw new Invalid("validation", "context-window");
    }
    if (in.topP() != null && !(in.topP() >= 0 && in.topP() <= 1)) throw new Invalid("validation", "top-p");
    if (in.timeoutSeconds() != null && (in.timeoutSeconds() < 5 || in.timeoutSeconds() > 600)) throw new Invalid("validation", "timeout");
    String pricing = in.pricing() == null || in.pricing().isNull() ? null : Pricing.normalize(in.pricing());
    boolean changed = existing == null || !existing.providerModel().equals(providerModel) || !existing.protocol().equals(protocol)
        || !String.valueOf(existing.endpoint()).equals(endpoint) || !blank(in.apiKey());
    String status = changed ? "untested" : existing.status();
    return new Row(id, name, provider, purpose, hosting, protocol, endpoint, null, null, authentication, providerModel,
        in.enabled() == null || in.enabled(), in.availableToUsers() == null || in.availableToUsers(), temperature,
        maxOutput, in.contextWindow(), in.topP(), in.timeoutSeconds(), in.streaming(), in.structuredOutput(), pricing,
        status, existing != null && existing.hasKey(), existing == null ? 0 : existing.position());
  }

  private static boolean blank(String value) {
    return value == null || value.isBlank();
  }

  // ---- testing and selection ---------------------------------------------------------------------------------

  /** Makes one tiny structured call. Failure details are logged without secrets and never returned. */
  public Managed test(UUID id) {
    Row row = repository.find(id).orElseThrow(com.knowledgebridge.web.NotFoundException::new);
    String status = "failed";
    try {
      LlmClient.Completion completion = router.complete(target(row), "Reply with the JSON object {\"ok\": true}.", "ping", PING_SCHEMA);
      status = mapper.readTree(completion.content()).path("ok").isBoolean() ? "ready" : "failed";
    } catch (LlmClient.ProviderException | SecretCipher.SecretException | JacksonException | EndpointGuard.EndpointRejected e) {
      log.warn("Model test failed for {}: {}", id, e.getClass().getSimpleName());
    }
    repository.setStatus(id, status);
    return view(repository.find(id).orElseThrow(), appearance.all(AppearanceService.Kind.MODEL));
  }

  private LlmClient.Target target(Row r) {
    String key = null;
    if ("api-key".equals(r.authentication())) {
      key = cipher.decrypt(repository.keyBlob(r.id()).orElseThrow(SecretCipher.SecretException::new), r.id().toString());
    }
    return new LlmClient.Target(r.id().toString(), r.hosting(), r.protocol(), r.endpoint(), r.providerModel(), key,
        r.maxOutputTokens(), r.timeoutSeconds() == null ? 60 : r.timeoutSeconds());
  }

  /** The requested model if the caller may use it; otherwise the default, otherwise the first usable one. */
  public Selected resolve(String requestedId, boolean admin) {
    Optional<Row> chosen;
    if (!blank(requestedId)) {
      UUID id;
      try {
        id = UUID.fromString(requestedId);
      } catch (IllegalArgumentException e) {
        throw new Invalid("validation", "model-unavailable");
      }
      chosen = repository.find(id).filter(r -> usable(r, admin));
      if (chosen.isEmpty()) throw new Invalid("validation", "model-unavailable");
    } else {
      // The default, unless its circuit is open; then the first healthy model in the administrator's order. When every
      // model is failing, the default is still tried rather than refusing outright.
      Optional<Row> preferred = defaultModelId().flatMap(d -> repository.find(UUID.fromString(d))).filter(r -> usable(r, admin));
      List<Row> usableRows = repository.list().stream().filter(r -> usable(r, admin)).toList();
      chosen = preferred.filter(r -> health.available(r.id()))
          .or(() -> usableRows.stream().filter(r -> health.available(r.id())).findFirst())
          .or(() -> preferred)
          .or(() -> usableRows.stream().findFirst());
    }
    Row row = chosen.orElseThrow(() -> new UnavailableException("No answer model is configured", null));
    try {
      return selected(row);
    } catch (SecretCipher.SecretException e) {
      throw new UnavailableException("Stored credential cannot be used", null);
    }
  }

  private Selected selected(Row row) {
    return new Selected(row.id(), row.name(), target(row), pricing(row.pricingJson()), row.provider());
  }

  /**
   * The model to try after {@code failed} could not answer: the next enabled answer model, in the administrator's order,
   * that every signed-in person may use and whose circuit is closed. Empty when there is none (the failure is then reported).
   */
  public Optional<Selected> fallbackAfter(Selected failed) {
    for (Row row : repository.list()) {
      if (row.id().equals(failed.id()) || !usable(row, false) || !health.available(row.id())) continue;
      try {
        return Optional.of(selected(row));
      } catch (SecretCipher.SecretException e) {
        log.warn("Fallback model {} has an unreadable key; skipped", row.id());
      }
    }
    return Optional.empty();
  }

  /** The circuit breaker the answer service reports to. */
  public ModelHealth health() {
    return health;
  }

  // ---- default policy ----------------------------------------------------------------------------------------

  public Policy policy() {
    return repository.setting(POLICY_KEY).map(json -> {
      try {
        return mapper.readValue(json, Policy.class);
      } catch (JacksonException e) {
        return defaults();
      }
    }).orElseGet(ModelService::defaults);
  }

  private static Policy defaults() {
    return new Policy("manual", null, null, 30, 5, "USD");
  }

  private Optional<String> defaultModelId() {
    return Optional.ofNullable(policy().modelId());
  }

  public Policy setPolicy(Policy policy) {
    if (!"manual".equals(policy.strategy())) throw new Invalid("validation", "only-manual-default-is-available");
    if (policy.modelId() != null) {
      UUID id;
      try {
        id = UUID.fromString(policy.modelId());
      } catch (IllegalArgumentException e) {
        throw new Invalid("validation", "model");
      }
      if (repository.find(id).filter(r -> usable(r, true)).isEmpty()) throw new Invalid("validation", "model-unavailable");
    }
    try {
      repository.putSetting(POLICY_KEY, mapper.writeValueAsString(policy));
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
    return policy;
  }
}
