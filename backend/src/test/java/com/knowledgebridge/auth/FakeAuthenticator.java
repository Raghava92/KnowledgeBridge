package com.knowledgebridge.auth;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * A software passkey authenticator that produces real WebAuthn registration and assertion messages (ES256, "none"
 * attestation, backup-eligible and backed-up flags like a password manager), so the server's verification is exercised
 * with genuine cryptography instead of canned bytes.
 */
final class FakeAuthenticator {
  static final int UP = 0x01;
  static final int UV = 0x04;
  static final int BE = 0x08;
  static final int BS = 0x10;
  static final int AT = 0x40;

  record Registration(byte[] clientDataJson, byte[] attestationObject, byte[] credentialId) {}

  record Assertion(byte[] clientDataJson, byte[] authenticatorData, byte[] signature) {}

  final KeyPair pair;
  final byte[] credentialId = new byte[32];
  final String rpId;
  final String origin;
  int flags = UP | UV | BE | BS;
  long counter = 0;

  FakeAuthenticator(String rpId, String origin) throws Exception {
    KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
    generator.initialize(new ECGenParameterSpec("secp256r1"));
    this.pair = generator.generateKeyPair();
    new java.security.SecureRandom().nextBytes(credentialId);
    this.rpId = rpId;
    this.origin = origin;
  }

  private static String b64(byte[] bytes) {
    return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
  }

  private static byte[] sha256(byte[] data) throws Exception {
    return MessageDigest.getInstance("SHA-256").digest(data);
  }

  private byte[] clientData(String type, byte[] challenge) {
    String json = "{\"type\":\"" + type + "\",\"challenge\":\"" + b64(challenge) + "\",\"origin\":\"" + origin + "\",\"crossOrigin\":false}";
    return json.getBytes(StandardCharsets.UTF_8);
  }

  // ---- minimal CBOR (definite lengths; unsigned/negative integers, byte and text strings, maps) ---------------------------

  private static void head(ByteArrayOutputStream out, int major, long value) {
    int m = major << 5;
    if (value < 24) out.write(m | (int) value);
    else if (value < 256) { out.write(m | 24); out.write((int) value); }
    else if (value < 65536) { out.write(m | 25); out.write((int) (value >> 8)); out.write((int) value); }
    else throw new IllegalArgumentException("too large for this helper");
  }

  private static void integer(ByteArrayOutputStream out, long value) {
    if (value >= 0) head(out, 0, value);
    else head(out, 1, -1 - value);
  }

  private static void bytes(ByteArrayOutputStream out, byte[] value) {
    head(out, 2, value.length);
    out.writeBytes(value);
  }

  private static void text(ByteArrayOutputStream out, String value) {
    byte[] data = value.getBytes(StandardCharsets.UTF_8);
    head(out, 3, data.length);
    out.writeBytes(data);
  }

  private static byte[] fixed32(java.math.BigInteger value) {
    byte[] raw = value.toByteArray();
    byte[] out = new byte[32];
    int copy = Math.min(raw.length, 32);
    System.arraycopy(raw, raw.length - copy, out, 32 - copy, copy);
    return out;
  }

  private byte[] coseKey() {
    ECPublicKey key = (ECPublicKey) pair.getPublic();
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    head(out, 5, 5);
    integer(out, 1); integer(out, 2);        // kty: EC2
    integer(out, 3); integer(out, -7);       // alg: ES256
    integer(out, -1); integer(out, 1);       // crv: P-256
    integer(out, -2); bytes(out, fixed32(key.getW().getAffineX()));
    integer(out, -3); bytes(out, fixed32(key.getW().getAffineY()));
    return out.toByteArray();
  }

  private byte[] authenticatorData(boolean attested) throws Exception {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    out.writeBytes(sha256(rpId.getBytes(StandardCharsets.UTF_8)));
    out.write(flags | (attested ? AT : 0));
    out.writeBytes(ByteBuffer.allocate(4).putInt((int) counter).array());
    if (attested) {
      out.writeBytes(new byte[16]);                                  // AAGUID: a password manager reports zeros
      out.writeBytes(ByteBuffer.allocate(2).putShort((short) credentialId.length).array());
      out.writeBytes(credentialId);
      out.writeBytes(coseKey());
    }
    return out.toByteArray();
  }

  Registration register(byte[] challenge) throws Exception {
    byte[] authData = authenticatorData(true);
    ByteArrayOutputStream attestation = new ByteArrayOutputStream();
    head(attestation, 5, 3);
    text(attestation, "fmt"); text(attestation, "none");
    text(attestation, "attStmt"); head(attestation, 5, 0);
    text(attestation, "authData"); bytes(attestation, authData);
    return new Registration(clientData("webauthn.create", challenge), attestation.toByteArray(), credentialId);
  }

  Assertion sign(byte[] challenge) throws Exception {
    counter++;
    byte[] clientData = clientData("webauthn.get", challenge);
    byte[] authData = authenticatorData(false);
    Signature signature = Signature.getInstance("SHA256withECDSA");
    signature.initSign(pair.getPrivate());
    signature.update(authData);
    signature.update(sha256(clientData));
    return new Assertion(clientData, authData, signature.sign());
  }

  static Map<String, Object> unused() {
    return new LinkedHashMap<>();
  }
}
