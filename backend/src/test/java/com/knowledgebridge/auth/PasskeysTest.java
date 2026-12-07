package com.knowledgebridge.auth;

import static org.assertj.core.api.Assertions.assertThat;

import java.security.SecureRandom;
import org.junit.jupiter.api.Test;

/** Real registration and sign-in messages from a software authenticator, checked by the same code the server uses. */
class PasskeysTest {
  private static final String RP = "localhost";
  private static final String ORIGIN = "http://localhost:5173";
  private final SecureRandom random = new SecureRandom();

  private byte[] challenge() {
    byte[] challenge = new byte[32];
    random.nextBytes(challenge);
    return challenge;
  }

  private Passkeys passkeys(String verification) {
    return new Passkeys(RP, "KnowledgeBridge", ORIGIN + ",http://localhost:8080", verification);
  }

  @Test
  void aPasswordManagerRegistrationIsAcceptedAndItsKeyVerifiesALaterSignIn() throws Exception {
    Passkeys server = passkeys("preferred");
    FakeAuthenticator manager = new FakeAuthenticator(RP, ORIGIN);
    byte[] registerChallenge = challenge();
    var message = manager.register(registerChallenge);

    var registered = server.verifyRegistration(registerChallenge, message.clientDataJson(), message.attestationObject());

    assertThat(registered).as("registration").isPresent();
    assertThat(registered.get().credentialId()).isEqualTo(manager.credentialId);
    assertThat(registered.get().backupEligible()).isTrue();

    byte[] signChallenge = challenge();
    var assertion = manager.sign(signChallenge);
    var stored = new Passkeys.Stored(registered.get().credentialId(), registered.get().credentialData(), registered.get().signCount(), registered.get().backupEligible());
    var count = server.verifyAssertion(signChallenge, stored, assertion.clientDataJson(), assertion.authenticatorData(), assertion.signature());

    assertThat(count).as("sign-in").isPresent();
    assertThat(count.get()).isEqualTo(1L);
  }

  @Test
  void aKeyThatDoesNotReportUserVerificationWorksUnderPreferredButNotRequired() throws Exception {
    FakeAuthenticator manager = new FakeAuthenticator(RP, ORIGIN);
    manager.flags = FakeAuthenticator.UP | FakeAuthenticator.BE | FakeAuthenticator.BS; // no UV flag
    byte[] challenge = challenge();
    var message = manager.register(challenge);

    assertThat(passkeys("preferred").verifyRegistration(challenge, message.clientDataJson(), message.attestationObject())).isPresent();
    assertThat(passkeys("required").verifyRegistration(challenge, message.clientDataJson(), message.attestationObject())).isEmpty();
  }

  @Test
  void aSignInFromTheWrongAddressOrWithAnotherChallengeOrKeyIsRefused() throws Exception {
    Passkeys server = passkeys("preferred");
    FakeAuthenticator manager = new FakeAuthenticator(RP, ORIGIN);
    byte[] registerChallenge = challenge();
    var message = manager.register(registerChallenge);
    var registered = server.verifyRegistration(registerChallenge, message.clientDataJson(), message.attestationObject()).orElseThrow();
    var stored = new Passkeys.Stored(registered.credentialId(), registered.credentialData(), registered.signCount(), registered.backupEligible());

    byte[] signChallenge = challenge();
    var good = manager.sign(signChallenge);
    assertThat(server.verifyAssertion(challenge(), stored, good.clientDataJson(), good.authenticatorData(), good.signature())).isEmpty();

    FakeAuthenticator elsewhere = new FakeAuthenticator(RP, "http://127.0.0.1:5173");
    var wrongOrigin = elsewhere.register(registerChallenge);
    assertThat(server.verifyRegistration(registerChallenge, wrongOrigin.clientDataJson(), wrongOrigin.attestationObject())).isEmpty();

    FakeAuthenticator other = new FakeAuthenticator(RP, ORIGIN);
    var forged = other.sign(signChallenge);
    assertThat(server.verifyAssertion(signChallenge, stored, forged.clientDataJson(), forged.authenticatorData(), forged.signature())).isEmpty();
  }
}
