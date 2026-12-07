package com.knowledgebridge.integrations;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpRequest;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * The OAuth 2.0 application registration for each provider and the two calls every provider shares (build the
 * authorization URL, exchange or refresh a token). Endpoints and parameters follow each provider's documentation (read
 * 2026-10-21); where a provider does not document PKCE it is not sent. Client ids and secrets come from server settings, or
 * from a registration an administrator stored in the app ({@link OAuthAppSettings}), which wins.
 */
@Component
public class OAuthApps {
  /** {@code scope} is already joined with the separator the provider expects. {@code json} sends the token request as JSON. */
  public record App(String provider, String authorizeUrl, String tokenUrl, String clientId, String clientSecret, String scope,
      boolean pkce, boolean json, Map<String, String> authorizeParams) {
    public boolean configured() {
      return !clientId.isBlank() && !clientSecret.isBlank();
    }

    /** The same application signed in with another registration, and its sign-in addresses when those change too. */
    App withClient(String id, String secret, String authorize, String token) {
      return new App(provider, authorize, token, id, secret, scope, pkce, json, authorizeParams);
    }
  }

  /** What a token request returns; refresh and expiry are optional. */
  public record Token(String accessToken, String refreshToken, Instant expiresAt, JsonNode raw) {}

  private final Map<String, App> apps = new LinkedHashMap<>();
  private final ObjectMapper mapper;
  private final OAuthAppSettings stored;
  private final String microsoftBase;

  /** The registrations from server settings; {@link OAuthAppSettings} holds the ones an administrator added in the app. */
  public OAuthApps(ObjectMapper mapper, OAuthAppSettings stored,
      @Value("${kb.github.web-base:https://github.com}") String githubWeb,
      @Value("${KB_GITHUB_CLIENT_ID:}") String githubId, @Value("${KB_GITHUB_CLIENT_SECRET:}") String githubSecret,
      @Value("${KB_GITHUB_SCOPES:read:user public_repo}") String githubScope,
      @Value("${kb.slack.web-base:https://slack.com}") String slackWeb, @Value("${kb.slack.api-base:https://slack.com/api}") String slackApi,
      @Value("${KB_SLACK_CLIENT_ID:}") String slackId, @Value("${KB_SLACK_CLIENT_SECRET:}") String slackSecret,
      @Value("${KB_SLACK_SCOPES:channels:read,channels:history}") String slackScope,
      @Value("${kb.atlassian.auth-base:https://auth.atlassian.com}") String atlassianAuth,
      @Value("${KB_ATLASSIAN_CLIENT_ID:}") String atlassianId, @Value("${KB_ATLASSIAN_CLIENT_SECRET:}") String atlassianSecret,
      @Value("${KB_ATLASSIAN_SCOPES:read:confluence-content.all search:confluence offline_access}") String atlassianScope,
      @Value("${KB_JIRA_SCOPES:read:jira-work read:jira-user offline_access}") String jiraScope,
      @Value("${kb.google.auth-base:https://accounts.google.com}") String googleAuth, @Value("${kb.google.token-base:https://oauth2.googleapis.com}") String googleToken,
      @Value("${KB_GOOGLE_CLIENT_ID:}") String googleId, @Value("${KB_GOOGLE_CLIENT_SECRET:}") String googleSecret,
      @Value("${KB_GOOGLE_SCOPES:https://www.googleapis.com/auth/drive.readonly}") String googleScope,
      @Value("${kb.microsoft.login-base:https://login.microsoftonline.com}") String microsoftLogin,
      @Value("${KB_MICROSOFT_TENANT:organizations}") String tenant,
      @Value("${KB_MICROSOFT_CLIENT_ID:}") String microsoftId, @Value("${KB_MICROSOFT_CLIENT_SECRET:}") String microsoftSecret,
      @Value("${KB_MICROSOFT_SCOPES:offline_access User.Read https://graph.microsoft.com/ChannelMessage.Read.All https://graph.microsoft.com/Team.ReadBasic.All https://graph.microsoft.com/Channel.ReadBasic.All https://graph.microsoft.com/Files.Read https://graph.microsoft.com/OnlineMeetings.Read https://graph.microsoft.com/OnlineMeetingTranscript.Read.All https://graph.microsoft.com/Calendars.Read}") String microsoftScope,
      @Value("${KB_GMAIL_SCOPES:https://www.googleapis.com/auth/gmail.readonly}") String gmailScope,
      @Value("${KB_OUTLOOK_SCOPES:offline_access User.Read https://graph.microsoft.com/Mail.Read}") String outlookScope,
      @Value("${KB_ONEDRIVE_SCOPES:offline_access User.Read https://graph.microsoft.com/Files.Read.All https://graph.microsoft.com/Sites.Read.All}")
      String onedriveScope) {
    this.mapper = mapper;
    this.stored = stored;
    this.microsoftBase = trim(microsoftLogin);
    String gh = trim(githubWeb);
    apps.put("github", new App("github", gh + "/login/oauth/authorize", gh + "/login/oauth/access_token", githubId.strip(), githubSecret.strip(),
        githubScope.strip(), true, false, Map.of()));
    apps.put("slack", new App("slack", trim(slackWeb) + "/oauth/v2/authorize", trim(slackApi) + "/oauth.v2.access", slackId.strip(), slackSecret.strip(),
        slackScope.strip(), false, false, Map.of()));
    apps.put("confluence", new App("confluence", trim(atlassianAuth) + "/authorize", trim(atlassianAuth) + "/oauth/token", atlassianId.strip(),
        atlassianSecret.strip(), atlassianScope.strip(), false, true, Map.of("audience", "api.atlassian.com", "prompt", "consent")));
    // Jira: the same Atlassian app registration, asking only to read issues and the people named on them.
    apps.put("jira", new App("jira", trim(atlassianAuth) + "/authorize", trim(atlassianAuth) + "/oauth/token", atlassianId.strip(),
        atlassianSecret.strip(), jiraScope.strip(), false, true, Map.of("audience", "api.atlassian.com", "prompt", "consent")));
    apps.put("drive", new App("drive", trim(googleAuth) + "/o/oauth2/v2/auth", trim(googleToken) + "/token", googleId.strip(), googleSecret.strip(),
        googleScope.strip(), false, false, Map.of("access_type", "offline", "prompt", "consent")));
    String ms = trim(microsoftLogin) + "/" + tenant.strip() + "/oauth2/v2.0";
    apps.put("teams", new App("teams", ms + "/authorize", ms + "/token", microsoftId.strip(), microsoftSecret.strip(), microsoftScope.strip(),
        true, false, Map.of("response_mode", "query")));
    // Mail uses the same Google and Microsoft app registrations with their own, narrower consent.
    apps.put("gmail", new App("gmail", trim(googleAuth) + "/o/oauth2/v2/auth", trim(googleToken) + "/token", googleId.strip(), googleSecret.strip(),
        gmailScope.strip(), false, false, Map.of("access_type", "offline", "prompt", "consent")));
    apps.put("outlook", new App("outlook", ms + "/authorize", ms + "/token", microsoftId.strip(), microsoftSecret.strip(), outlookScope.strip(),
        true, false, Map.of("response_mode", "query")));
    // OneDrive and SharePoint files: the same Microsoft app registration, asking only to read files and sites.
    apps.put("onedrive", new App("onedrive", ms + "/authorize", ms + "/token", microsoftId.strip(), microsoftSecret.strip(),
        onedriveScope.strip(), true, false, Map.of("response_mode", "query")));
  }

  private static String trim(String base) {
    return base.strip().replaceAll("/+$", "");
  }

  /**
   * The application a built-in plugin signs in with: the registration an administrator stored in the app when there is one,
   * otherwise the one from server settings; null for a provider without sign-in.
   */
  public App app(String provider) {
    App base = apps.get(provider);
    String vendor = OAuthAppSettings.vendorOf(provider);
    if (base == null || vendor == null) return base;
    return stored.find(vendor).map(own -> {
      if (!"microsoft".equals(vendor) || own.directory().isEmpty()) {
        return base.withClient(own.clientId(), own.clientSecret(), base.authorizeUrl(), base.tokenUrl());
      }
      String ms = microsoftBase + "/" + own.directory() + "/oauth2/v2.0";
      return base.withClient(own.clientId(), own.clientSecret(), ms + "/authorize", ms + "/token");
    }).orElse(base);
  }

  /** Whether the server settings alone (no registration stored in the app) give this provider a complete application. */
  public boolean configuredByServer(String provider) {
    App base = apps.get(provider);
    return base != null && base.configured();
  }

  public String authorizeUrl(App app, String redirectUri, String state, String challenge) {
    StringBuilder url = new StringBuilder(app.authorizeUrl()).append("?client_id=").append(ApiHttp.enc(app.clientId()))
        .append("&response_type=code&redirect_uri=").append(ApiHttp.enc(redirectUri)).append("&scope=").append(ApiHttp.enc(app.scope()))
        .append("&state=").append(ApiHttp.enc(state));
    app.authorizeParams().forEach((name, value) -> url.append('&').append(name).append('=').append(ApiHttp.enc(value)));
    if (app.pkce()) url.append("&code_challenge=").append(ApiHttp.enc(challenge)).append("&code_challenge_method=S256");
    return url.toString();
  }

  public Token exchange(App app, String code, String redirectUri, String verifier) {
    Map<String, String> fields = new LinkedHashMap<>();
    fields.put("grant_type", "authorization_code");
    fields.put("client_id", app.clientId());
    fields.put("client_secret", app.clientSecret());
    fields.put("code", code);
    fields.put("redirect_uri", redirectUri);
    if (app.pkce()) fields.put("code_verifier", verifier);
    return token(app, fields);
  }

  public Token refresh(App app, String refreshToken) {
    Map<String, String> fields = new LinkedHashMap<>();
    fields.put("grant_type", "refresh_token");
    fields.put("client_id", app.clientId());
    fields.put("client_secret", app.clientSecret());
    fields.put("refresh_token", refreshToken);
    return token(app, fields);
  }

  private Token token(App app, Map<String, String> fields) {
    String body;
    String contentType;
    try {
      if (app.json()) {
        body = mapper.writeValueAsString(fields);
        contentType = "application/json";
      } else {
        StringBuilder form = new StringBuilder();
        fields.forEach((name, value) -> form.append(form.length() == 0 ? "" : "&").append(name).append('=').append(ApiHttp.enc(value)));
        body = form.toString();
        contentType = "application/x-www-form-urlencoded";
      }
    } catch (JacksonException e) {
      throw new ProviderError("rejected");
    }
    HttpRequest request = HttpRequest.newBuilder(URI.create(app.tokenUrl())).timeout(Duration.ofSeconds(15)).header("Accept", "application/json")
        .header("Content-Type", contentType).POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8)).build();
    JsonNode json;
    try {
      json = ApiHttp.parse(mapper, ApiHttp.send(request));
    } catch (ProviderError e) {
      // A bad or used code or refresh token is answered with 400/403: that is a rejected grant, not an outage.
      throw "unavailable".equals(e.code()) ? e : new ProviderError("unauthorized".equals(e.code()) ? "unauthorized" : "rejected");
    }
    String access = json.path("access_token").asText("");
    if (access.isEmpty() || json.hasNonNull("error")) throw new ProviderError("rejected"); // some providers answer 200 with {"error": ...}
    String refresh = json.path("refresh_token").asText("");
    Instant expires = json.path("expires_in").canConvertToLong() && json.path("expires_in").asLong() > 0
        ? Instant.now().plusSeconds(json.path("expires_in").asLong()) : null;
    return new Token(access, refresh.isEmpty() ? null : refresh, expires, json);
  }
}
