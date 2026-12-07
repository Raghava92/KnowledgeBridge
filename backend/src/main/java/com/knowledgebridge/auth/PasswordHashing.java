package com.knowledgebridge.auth;

import java.util.Map;
import java.util.concurrent.Semaphore;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.DelegatingPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

/**
 * How passwords and backup codes are hashed. New hashes use Argon2id with the OWASP minimum (19 MiB of memory, 2 iterations,
 * 1 lane, 16-byte salt, 32-byte hash) and carry an {@code {argon2id}} prefix. Hashes without a prefix are bcrypt and still
 * verify; the sign-in that verifies one stores an Argon2id hash in its place ({@link #upgradeEncoding}).
 *
 * <p>Argon2id is memory-hard by design, so at most {@value #CONCURRENT} hashes run at once (about 76 MiB): a burst of
 * sign-ins waits instead of exhausting memory. The sign-in lockout already limits guesses per account.
 */
public final class PasswordHashing implements PasswordEncoder {
  static final int CONCURRENT = 4;
  private static final String CURRENT = "argon2id";

  private final PasswordEncoder delegate;
  private final Semaphore slots = new Semaphore(CONCURRENT, true);

  public PasswordHashing() {
    BCryptPasswordEncoder bcrypt = new BCryptPasswordEncoder();
    DelegatingPasswordEncoder delegating = new DelegatingPasswordEncoder(CURRENT,
        Map.of(CURRENT, new Argon2PasswordEncoder(16, 32, 1, 19_456, 2), "bcrypt", bcrypt));
    delegating.setDefaultPasswordEncoderForMatches(bcrypt);
    this.delegate = delegating;
  }

  @Override
  public String encode(CharSequence raw) {
    return bounded(() -> delegate.encode(raw));
  }

  @Override
  public boolean matches(CharSequence raw, String encoded) {
    return bounded(() -> delegate.matches(raw, encoded));
  }

  @Override
  public boolean upgradeEncoding(String encoded) {
    return delegate.upgradeEncoding(encoded);
  }

  private <T> T bounded(java.util.function.Supplier<T> work) {
    try {
      slots.acquire();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IllegalStateException("interrupted while waiting to hash");
    }
    try {
      return work.get();
    } finally {
      slots.release();
    }
  }
}
