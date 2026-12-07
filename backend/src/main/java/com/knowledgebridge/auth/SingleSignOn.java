package com.knowledgebridge.auth;

import com.knowledgebridge.web.AppSettings;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import com.knowledgebridge.access.AccessDomains;
import com.knowledgebridge.access.Rejected;
import com.knowledgebridge.integrations.ApiHttp;
import com.knowledgebridge.integrations.ProviderError;
import com.knowledgebridge.secret.SecretCipher;
import java.net.URI;
import java.net.http.HttpRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Optional single sign-on with Google, Microsoft Entra ID or Okta over OpenID Connect (authorization code flow with PKCE and
 * a nonce). The ID token comes straight from the provider's token endpoint over TLS, so its issuer is established by that
 * connection (OpenID Connect Core 3.1.3.7); its issuer, audience, expiry and nonce are still checked. Only a verified email
 * address is accepted. A person signs in only if they already have an account, or their address is at an allowed domain.
 * Client secrets are stored encrypted and never returned.
 */
@Service
public class SingleSignOn {
  /** Session attribute holding the sign-in step that follows a provider's callback, read once by the sign-in page. */
  public static final String RESULT = "kb.sso.result";
  private static final String KEY = "sso_providers";
  private static final int FLOW_MINUTES = 10;
  private static final SecureRandom RANDOM = new SecureRandom();
  private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
  private static final Pattern GUID = Pattern.compile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");
  private static final Pattern HOST = Pattern.compile("^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$");
  private static final Pattern CLIENT_ID = Pattern.compile("^[\\x21-\\x7E]{1,200}$");
  private static final Map<String, String> NAMES = Map.of("google", "Google", "microsoft", "Microsoft", "okta", "Okta");
  private static final List<String> ORDER = List.of("google", "microsoft", "okta");

  /** What an administrator sees: never the secret, only whether one is stored. */
  public record ProviderView(String id, String name, boolean enabled, String clientId, String directory, boolean secretSet,
      String redirectUri, boolean ready) {}

  /** What an administrator sends; a blank secret keeps the stored one. */
  public record ProviderUpdate(Boolean enabled, String clientId, String directory, String clientSecret) {}

  record Endpoints(String authorize, String token, String issuer) {}

  private final JdbcClient jdbc;
  private final ObjectMapper mapper;
  private final SecretCipher cipher;
  private final SecurityStore store;
  private final UserRepository users;
  private final AccessDomains domains;
  private final AuditService audit;
  private final String publicUrl;

  public SingleSignOn(JdbcClient jdbc, ObjectMapper mapper, SecretCipher cipher, SecurityStore store, UserRepository users,
      AccessDomains domains, AuditService audit, @Value("${KB_PUBLIC_URL:http://localhost:5173}") String publicUrl) {
    this.jdbc = jdbc;
    this.mapper = mapper;
    this.cipher = cipher;
    this.store = store;
    this.users = users;
    this.domains = domains;
    this.audit = audit;
    this.publicUrl = publicUrl.strip().replaceAll("/+$", "");
  }

  /** The callback address to register with the provider; built from KB_PUBLIC_URL. */
  public String redirectUri(String provider) {
    return publicUrl + "/api/security/sso/" + provider + "/callback";
  }

  /** The providers shown on the sign-in page: switched on and fully set up. */
  public List<Map<String, String>> signInOptions() {
    ObjectNode all = settings();
    List<Map<String, String>> out = new ArrayList<>();
    for (String id : ORDER) if (ready(id, all.path(id))) out.add(Map.of("id", id, "name", NAMES.get(id)));
    return out;
  }

  /** Every supported provider with its stored settings, for administrators. */
  public List<ProviderView> providers() {
    ObjectNode all = settings();
    List<ProviderView> out = new ArrayList<>();
    for (String id : ORDER) {
      JsonNode p = all.path(id);
      out.add(new ProviderView(id, NAMES.get(id), p.path("enabled").asBoolean(false), p.path("clientId").asText(""),
          p.path("directory").asText(""), !p.path("secret").asText("").isEmpty(), redirectUri(id), ready(id, p)));
    }
    return out;
  }

  /**
   * Updates one provider. Rejects a malformed client ID, Microsoft tenant ID or Okta domain, a secret when no encryption key
   * is configured, and switching on a provider that is not fully set up.
   */
  public List<ProviderView> save(KbPrincipal actor, String id, ProviderUpdate update) {
    if (!NAMES.containsKey(id) || update == null) throw new IllegalArgumentException("provider");
    ObjectNode all = settings();
    ObjectNode p = all.path(id).isObject() ? (ObjectNode) all.get(id) : mapper.createObjectNode();
    String clientId = update.clientId() == null ? p.path("clientId").asText("") : update.clientId().strip();
    if (!clientId.isEmpty() && !CLIENT_ID.matcher(clientId).matches()) throw new Rejected("client-id");
    String directory = update.directory() == null ? p.path("directory").asText("") : update.directory().strip().toLowerCase(Locale.ROOT);
    if ("microsoft".equals(id) && !directory.isEmpty() && !GUID.matcher(directory).matches()) throw new Rejected("tenant");
    if ("okta".equals(id)) {
      directory = directory.replaceFirst("^https://", "").replaceAll("/+$", "");
      if (!directory.isEmpty() && !HOST.matcher(directory).matches()) throw new Rejected("okta-domain");
    }
    p.put("clientId", clientId);
    p.put("directory", "google".equals(id) ? "" : directory);
    String secret = update.clientSecret() == null ? "" : update.clientSecret().strip();
    if (!secret.isEmpty()) {
      if (secret.length() > 500) throw new Rejected("client-secret");
      if (!cipher.available()) throw new Rejected("secret-key-missing");
      p.put("secret", Base64.getEncoder().encodeToString(cipher.encrypt(secret, owner(id))));
    }
    boolean enabled = update.enabled() == null ? p.path("enabled").asBoolean(false) : update.enabled();
    p.put("enabled", enabled);
    if (enabled && !complete(id, p)) throw new Rejected("incomplete");
    all.set(id, p);
    write(all);
    audit.record(actor.id(), "access.sso.update", id, enabled ? "on" : "off");
    return providers();
  }

  /** Starts a sign-in: the state is a single-use flow holding the nonce and the PKCE verifier. */
  public String start(String provider) {
    JsonNode p = settings().path(provider);
    if (!ready(provider, p)) throw new Rejected("unavailable");
    Endpoints endpoints = endpoints(provider, p.path("directory").asText(""));
    String state = random();
    String nonce = random();
    String verifier = random() + random();
    ObjectNode command = mapper.createObjectNode().put("provider", provider).put("nonce", nonce).put("verifier", verifier);
    store.createFlow(state, null, "", "sso", "sso", command.toString(), null, null, FLOW_MINUTES);
    return endpoints.authorize() + "?client_id=" + ApiHttp.enc(p.path("clientId").asText()) + "&response_type=code"
        + "&redirect_uri=" + ApiHttp.enc(redirectUri(provider)) + "&scope=" + ApiHttp.enc("openid email profile")
        + "&state=" + ApiHttp.enc(state) + "&nonce=" + ApiHttp.enc(nonce)
        + "&code_challenge=" + ApiHttp.enc(challenge(verifier)) + "&code_challenge_method=S256"
        + ("google".equals(provider) ? "&prompt=select_account" : "");
  }

  /** Finishes a sign-in and returns the account to sign in; every failure is a {@link Rejected}. */
  public KbPrincipal complete(String provider, String code, String state) {
    if (code == null || code.isBlank() || code.length() > 4096 || state == null || state.length() > 200) throw new Rejected("failed");
    SecurityStore.Flow flow = store.flow(state).filter(f -> "sso".equals(f.action())).orElseThrow(() -> new Rejected("expired"));
    store.deleteFlow(flow.id());
    JsonNode command = read(flow.command());
    if (!provider.equals(command.path("provider").asText())) throw new Rejected("failed");
    JsonNode p = settings().path(provider);
    if (!ready(provider, p)) throw new Rejected("unavailable");
    String clientId = p.path("clientId").asText();
    String directory = p.path("directory").asText("");
    Endpoints endpoints = endpoints(provider, directory);
    String secret;
    try {
      secret = cipher.decrypt(Base64.getDecoder().decode(p.path("secret").asText()), owner(provider));
    } catch (RuntimeException e) {
      throw new Rejected("unavailable");
    }
    JsonNode claims = idToken(exchange(endpoints, clientId, secret, code, redirectUri(provider), command.path("verifier").asText()));
    String email = verifiedEmail(provider, claims, endpoints, clientId, directory, command.path("nonce").asText());
    Optional<KbPrincipal> existing = users.findByEmail(email).filter(KbPrincipal::enabled);
    KbPrincipal principal = existing.or(() -> domains.canProvision(email)
        ? domains.provision(email).flatMap(users::findById).filter(KbPrincipal::enabled) : Optional.empty())
        .orElseThrow(() -> new Rejected("no-account"));
    audit.record(principal.id(), "security.sso.signin", principal.email(), provider);
    return principal;
  }

  String verifiedEmail(String provider, JsonNode claims, Endpoints endpoints, String clientId, String directory, String nonce) {
    String issuer = claims.path("iss").asText();
    boolean googleShort = "google".equals(provider) && "accounts.google.com".equals(issuer);
    if (!endpoints.issuer().equals(issuer) && !googleShort) throw new Rejected("failed");
    JsonNode aud = claims.path("aud");
    boolean audience = aud.isArray() ? containsText(aud, clientId) : clientId.equals(aud.asText());
    long now = Instant.now().getEpochSecond();
    if (!audience || claims.path("exp").asLong(0) < now - 60 || !nonce.equals(claims.path("nonce").asText())) throw new Rejected("failed");
    if ("microsoft".equals(provider) && !directory.equalsIgnoreCase(claims.path("tid").asText())) throw new Rejected("failed");
    String email = claims.path("email").asText("");
    if ("microsoft".equals(provider)) {
      // Entra ID has no email_verified claim; the account is limited to the one directory the administrator named.
      if (email.isEmpty()) email = claims.path("preferred_username").asText("");
    } else if (!claims.path("email_verified").asBoolean(false)) {
      throw new Rejected("unverified-email");
    }
    email = email.strip().toLowerCase(Locale.ROOT);
    if (email.length() < 3 || email.length() > 254 || email.indexOf('@') < 1) throw new Rejected("unverified-email");
    return email;
  }

  static Endpoints endpoints(String provider, String directory) {
    return switch (provider) {
      case "google" -> new Endpoints("https://accounts.google.com/o/oauth2/v2/auth", "https://oauth2.googleapis.com/token",
          "https://accounts.google.com");
      case "microsoft" -> {
        String base = "https://login.microsoftonline.com/" + directory;
        yield new Endpoints(base + "/oauth2/v2.0/authorize", base + "/oauth2/v2.0/token", base + "/v2.0");
      }
      case "okta" -> new Endpoints("https://" + directory + "/oauth2/v1/authorize", "https://" + directory + "/oauth2/v1/token",
          "https://" + directory);
      default -> throw new Rejected("unavailable");
    };
  }

  private JsonNode exchange(Endpoints endpoints, String clientId, String secret, String code, String redirect, String verifier) {
    String form = "grant_type=authorization_code&client_id=" + ApiHttp.enc(clientId) + "&client_secret=" + ApiHttp.enc(secret)
        + "&code=" + ApiHttp.enc(code) + "&redirect_uri=" + ApiHttp.enc(redirect) + "&code_verifier=" + ApiHttp.enc(verifier);
    HttpRequest request = HttpRequest.newBuilder(URI.create(endpoints.token())).timeout(Duration.ofSeconds(15))
        .header("Accept", "application/json").header("Content-Type", "application/x-www-form-urlencoded")
        .POST(HttpRequest.BodyPublishers.ofString(form, StandardCharsets.UTF_8)).build();
    try {
      return ApiHttp.parse(mapper, ApiHttp.send(request));
    } catch (ProviderError e) {
      throw new Rejected("failed");
    }
  }

  JsonNode idToken(JsonNode token) {
    String[] parts = token.path("id_token").asText("").split("\\.");
    if (parts.length != 3) throw new Rejected("failed");
    try {
      return mapper.readTree(Base64.getUrlDecoder().decode(parts[1]));
    } catch (IllegalArgumentException | tools.jackson.core.JacksonException e) {
      throw new Rejected("failed");
    }
  }

  private static boolean containsText(JsonNode array, String value) {
    for (JsonNode item : array) if (value.equals(item.asText())) return true;
    return false;
  }

  private boolean ready(String id, JsonNode p) {
    return p.path("enabled").asBoolean(false) && complete(id, p) && cipher.available();
  }

  private static boolean complete(String id, JsonNode p) {
    return !p.path("clientId").asText("").isEmpty() && !p.path("secret").asText("").isEmpty()
        && ("google".equals(id) || !p.path("directory").asText("").isEmpty());
  }

  private static String owner(String provider) {
    return "sso:" + provider;
  }

  private ObjectNode settings() {
    String json = AppSettings.get(jdbc, KEY).orElse("{}");
    JsonNode node = read(json);
    return node.isObject() ? (ObjectNode) node : mapper.createObjectNode();
  }

  private void write(ObjectNode all) {
    AppSettings.put(jdbc, KEY, all.toString());
  }

  private JsonNode read(String json) {
    try {
      return mapper.readTree(json == null ? "{}" : json);
    } catch (JacksonException e) {
      return mapper.createObjectNode();
    }
  }

  private static String random() {
    byte[] bytes = new byte[32];
    RANDOM.nextBytes(bytes);
    return B64.encodeToString(bytes);
  }

  private static String challenge(String verifier) {
    try {
      return B64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

}
