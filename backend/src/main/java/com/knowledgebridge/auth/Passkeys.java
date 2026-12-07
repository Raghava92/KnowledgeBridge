package com.knowledgebridge.auth;

import com.webauthn4j.WebAuthnManager;
import com.webauthn4j.converter.AttestedCredentialDataConverter;
import com.webauthn4j.converter.util.ObjectConverter;
import com.webauthn4j.credential.CredentialRecordImpl;
import com.webauthn4j.data.AuthenticationParameters;
import com.webauthn4j.data.AuthenticationRequest;
import com.webauthn4j.data.PublicKeyCredentialParameters;
import com.webauthn4j.data.PublicKeyCredentialType;
import com.webauthn4j.data.RegistrationData;
import com.webauthn4j.data.RegistrationParameters;
import com.webauthn4j.data.RegistrationRequest;
import com.webauthn4j.data.attestation.authenticator.AttestedCredentialData;
import com.webauthn4j.data.attestation.authenticator.AuthenticatorData;
import com.webauthn4j.data.attestation.statement.COSEAlgorithmIdentifier;
import com.webauthn4j.data.attestation.statement.NoneAttestationStatement;
import com.webauthn4j.data.client.Origin;
import com.webauthn4j.data.client.challenge.DefaultChallenge;
import com.webauthn4j.server.ServerProperty;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * WebAuthn relying-party checks, delegated to webauthn4j (origin, relying-party id hash, challenge, user presence and
 * verification, signature and counter). Attestation is not requested: the app needs the public key, not the maker.
 * A browser only accepts a domain name as relying-party id, so local development must use http://localhost.
 */
@Component
public class Passkeys {
  private static final Logger LOG = LoggerFactory.getLogger(Passkeys.class);

  /** A stored public key as needed to verify an assertion. */
  public record Stored(byte[] credentialId, byte[] credentialData, long signCount, boolean backupEligible) {}

  /** What a verified registration yields. */
  public record Registered(byte[] credentialId, byte[] credentialData, long signCount, boolean backupEligible) {}

  /** Algorithms offered to authenticators, in preference order: ES256 and RS256 (COSE -7 and -257). */
  public static final List<Long> ALGORITHMS = List.of(-7L, -257L);

  private final WebAuthnManager manager = WebAuthnManager.createNonStrictWebAuthnManager();
  private final AttestedCredentialDataConverter converter = new AttestedCredentialDataConverter(new ObjectConverter());
  private final String rpId;
  private final String rpName;
  private final Set<Origin> origins = new LinkedHashSet<>();
  private final String userVerification;

  public Passkeys(@Value("${KB_WEBAUTHN_RP_ID:localhost}") String rpId,
      @Value("${KB_WEBAUTHN_RP_NAME:KnowledgeBridge}") String rpName,
      @Value("${KB_WEBAUTHN_ORIGINS:http://localhost:5173,http://localhost:8080}") String origins,
      @Value("${KB_WEBAUTHN_USER_VERIFICATION:preferred}") String userVerification) {
    this.userVerification = List.of("required", "preferred", "discouraged").contains(userVerification.strip()) ? userVerification.strip() : "preferred";
    this.rpId = rpId.strip();
    this.rpName = rpName.strip();
    for (String origin : origins.split(",")) {
      if (!origin.isBlank()) this.origins.add(new Origin(origin.strip()));
    }
  }

  public String rpId() {
    return rpId;
  }

  /**
   * "preferred" (default) works with every password manager and security key; a second factor always follows the passkey,
   * so user verification adds little. "required" can be chosen for a workspace whose authenticators all support it.
   */
  public String userVerification() {
    return userVerification;
  }

  private boolean verifyRequired() {
    return "required".equals(userVerification);
  }

  public java.util.List<String> allowedOrigins() {
    return origins.stream().map(Origin::toString).toList();
  }

  public String rpName() {
    return rpName;
  }

  private ServerProperty server(byte[] challenge) {
    return ServerProperty.builder().origins(origins).rpId(rpId).challenge(new DefaultChallenge(challenge)).build();
  }

  /** Verifies a registration response; empty when anything about it is wrong. Never throws for bad client input. */
  public Optional<Registered> verifyRegistration(byte[] challenge, byte[] clientDataJson, byte[] attestationObject) {
    try {
      List<PublicKeyCredentialParameters> params = ALGORITHMS.stream()
          .map(a -> new PublicKeyCredentialParameters(PublicKeyCredentialType.PUBLIC_KEY, COSEAlgorithmIdentifier.create(a)))
          .toList();
      RegistrationData data = manager.verify(new RegistrationRequest(attestationObject, clientDataJson),
          new RegistrationParameters(server(challenge), params, verifyRequired(), true));
      AuthenticatorData<?> auth = data.getAttestationObject().getAuthenticatorData();
      AttestedCredentialData credential = auth.getAttestedCredentialData();
      if (credential == null) return Optional.empty();
      return Optional.of(new Registered(credential.getCredentialId(), converter.convert(credential), auth.getSignCount(),
          auth.isFlagBE()));
    } catch (RuntimeException e) {
      // The library's reason names the failed check (origin, relying-party id, challenge, user verification...). It holds
      // no credential material, and it is what an administrator needs to fix a password-manager compatibility problem.
      LOG.warn("Passkey registration rejected: {}: {} (relying party {}, allowed origins {})", e.getClass().getSimpleName(), e.getMessage(), rpId, origins);
      return Optional.empty();
    } catch (LinkageError e) {
      LOG.error("Passkey library is broken (a dependency version mismatch, not a bad passkey): {}", e.toString());
      return Optional.empty();
    }
  }

  /**
   * Verifies an assertion against one stored key and returns the new signature counter, or empty when invalid. A
   * counter that does not advance (when the authenticator uses counters) is refused as a possible cloned key.
   */
  public Optional<Long> verifyAssertion(byte[] challenge, Stored key, byte[] clientDataJson, byte[] authenticatorData,
      byte[] signature) {
    try {
      AttestedCredentialData credential = converter.convert(key.credentialData());
      CredentialRecordImpl record = new CredentialRecordImpl(new NoneAttestationStatement(), true, key.backupEligible(),
          false, key.signCount(), credential, null, null, null, null);
      var data = manager.verify(new AuthenticationRequest(key.credentialId(), authenticatorData, clientDataJson, signature),
          new AuthenticationParameters(server(challenge), record, List.of(key.credentialId()), verifyRequired(), true));
      if (!Arrays.equals(data.getCredentialId(), key.credentialId())) return Optional.empty();
      return Optional.of(data.getAuthenticatorData().getSignCount());
    } catch (RuntimeException e) {
      LOG.warn("Passkey sign-in rejected: {}: {} (relying party {}, allowed origins {})", e.getClass().getSimpleName(), e.getMessage(), rpId, origins);
      return Optional.empty();
    } catch (LinkageError e) {
      LOG.error("Passkey library is broken (a dependency version mismatch, not a bad passkey): {}", e.toString());
      return Optional.empty();
    }
  }
}
