package com.knowledgebridge.secret;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * The secret-storage wiring. The key provider defaults to the service's environment; a deployment that keeps its keys in
 * a key service declares its own {@link KeyProvider} bean (marked {@code @Primary}) and this default steps aside.
 */
@Configuration
public class SecretConfig {
  /**
   * {@code KB_SECRET_KEY_COMMAND}, when set, fetches the current key from a key service at startup (see {@link KeyCommand});
   * otherwise the key is {@code KB_SECRET_KEY}. Retired keys stay in {@code KB_SECRET_KEY_PREVIOUS} either way.
   */
  @Bean
  @ConditionalOnMissingBean(KeyProvider.class)
  KeyProvider environmentKeyProvider(@Value("${KB_SECRET_KEY:}") String current,
      @Value("${KB_SECRET_KEY_PREVIOUS:}") String older, @Value("${KB_SECRET_KEY_COMMAND:}") String command) {
    return new EnvironmentKeyProvider(command.isBlank() ? current : KeyCommand.run(command), older);
  }

  @Bean
  SecretCipher secretCipher(KeyProvider keys) {
    return new SecretCipher(keys);
  }
}
