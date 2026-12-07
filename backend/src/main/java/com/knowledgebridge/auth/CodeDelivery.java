package com.knowledgebridge.auth;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

/**
 * Sends one-time codes by e-mail (any SMTP server) and SMS (Twilio Messages API). A channel is available only when it
 * is configured; nothing is ever sent, logged or returned about codes or credentials. Failures reduce to
 * {@link DeliveryFailed}, which the API reports as "unavailable".
 */
@Component
public class CodeDelivery {
  public static class DeliveryFailed extends RuntimeException {
    public DeliveryFailed() {
      super("delivery failed", null, false, false);
    }
  }

  private static final Logger log = LoggerFactory.getLogger(CodeDelivery.class);

  private final ObjectProvider<JavaMailSender> mail;
  private final ObjectMapper mapper;
  private final String smtpHost;
  private final String from;
  private final String twilioSid;
  private final String twilioToken;
  private final String twilioFrom;
  private final String twilioBase;
  private final boolean devLog;
  private final HttpClient http = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofSeconds(8)).build();

  public CodeDelivery(ObjectProvider<JavaMailSender> mail, ObjectMapper mapper, @Value("${KB_SMTP_HOST:}") String smtpHost,
      @Value("${KB_SMTP_FROM:}") String from, @Value("${KB_TWILIO_ACCOUNT_SID:}") String twilioSid,
      @Value("${KB_TWILIO_AUTH_TOKEN:}") String twilioToken, @Value("${KB_TWILIO_FROM:}") String twilioFrom,
      @Value("${kb.twilio.base:https://api.twilio.com}") String twilioBase,
      @Value("${kb.delivery.dev-log:false}") boolean devLog) {
    this.devLog = devLog;
    this.mail = mail;
    this.mapper = mapper;
    this.smtpHost = smtpHost.strip();
    this.from = from.strip();
    this.twilioSid = twilioSid.strip();
    this.twilioToken = twilioToken.strip();
    this.twilioFrom = twilioFrom.strip();
    this.twilioBase = twilioBase.strip().replaceAll("/+$", "");
  }

  private boolean smtpConfigured() {
    return !smtpHost.isEmpty() && !from.isEmpty() && mail.getIfAvailable() != null;
  }

  private boolean twilioConfigured() {
    return !twilioSid.isEmpty() && !twilioToken.isEmpty() && !twilioFrom.isEmpty();
  }

  /** True with a working SMTP server, or in local development where messages are written to the backend log instead. */
  public boolean emailAvailable() {
    return smtpConfigured() || devLog;
  }

  /** True when e-mail is only written to the backend console (development), so a person will not receive it. */
  public boolean emailDevLog() {
    return devLog && !smtpConfigured();
  }

  public boolean smsDevLog() {
    return devLog && !twilioConfigured();
  }

  public boolean smsAvailable() {
    return twilioConfigured() || devLog;
  }

  public void sendEmail(String to, String subject, String text) {
    if (!smtpConfigured() && devLog) {
      log.warn("[DEV DELIVERY - nothing was sent] e-mail to {} | {} | {}", to, subject, text.replace('\n', ' '));
      return;
    }
    JavaMailSender sender = mail.getIfAvailable();
    if (!emailAvailable() || sender == null) throw new DeliveryFailed();
    try {
      SimpleMailMessage message = new SimpleMailMessage();
      message.setFrom(from);
      message.setTo(to);
      message.setSubject(subject);
      message.setText(text);
      sender.send(message);
    } catch (RuntimeException e) {
      log.warn("E-mail delivery failed: {}", e.getClass().getSimpleName());
      throw new DeliveryFailed();
    }
  }

  /** Twilio: POST /2010-04-01/Accounts/{sid}/Messages.json, form body To/From/Body, HTTP Basic (account SID : auth token). */
  public void sendSms(String toE164, String text) {
    if (!twilioConfigured() && devLog) {
      log.warn("[DEV DELIVERY - nothing was sent] SMS to {} | {}", toE164, text);
      return;
    }
    if (!smsAvailable()) throw new DeliveryFailed();
    String form = "To=" + enc(toE164) + "&From=" + enc(twilioFrom) + "&Body=" + enc(text);
    String basic = Base64.getEncoder().encodeToString((twilioSid + ":" + twilioToken).getBytes(StandardCharsets.UTF_8));
    HttpRequest request = HttpRequest.newBuilder(URI.create(twilioBase + "/2010-04-01/Accounts/" + enc(twilioSid) + "/Messages.json"))
        .timeout(Duration.ofSeconds(15)).header("Authorization", "Basic " + basic)
        .header("Content-Type", "application/x-www-form-urlencoded").header("Accept", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(form)).build();
    try {
      HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
      if (response.statusCode() < 200 || response.statusCode() >= 300) {
        log.warn("SMS delivery rejected with status {}", response.statusCode());
        throw new DeliveryFailed();
      }
      JsonNode body = mapper.readTree(response.body());
      if (!body.path("error_code").isMissingNode() && !body.path("error_code").isNull()) throw new DeliveryFailed();
    } catch (IOException e) {
      throw new DeliveryFailed();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new DeliveryFailed();
    }
  }

  private static String enc(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8);
  }
}
