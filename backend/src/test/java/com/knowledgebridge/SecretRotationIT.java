package com.knowledgebridge;

import static org.assertj.core.api.Assertions.assertThat;

import tools.jackson.databind.ObjectMapper;
import com.knowledgebridge.gbrain.GbrainIndex;
import com.knowledgebridge.secret.EnvironmentKeyProvider;
import com.knowledgebridge.secret.SecretCipher;
import com.knowledgebridge.secret.SecretRewrap;
import java.util.Arrays;
import java.util.Base64;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;

/** Key rotation re-wraps stored secrets under the new key, so the old key can be removed afterwards. */
@SpringBootTest
@ActiveProfiles("test")
class SecretRotationIT {
  @Autowired JdbcClient jdbc;
  @Autowired ObjectMapper mapper;
  @Autowired TransactionTemplate transactions;
  @MockitoBean GbrainIndex index;

  private static String key(int fill) {
    byte[] raw = new byte[32];
    Arrays.fill(raw, (byte) fill);
    return Base64.getEncoder().encodeToString(raw);
  }

  @BeforeEach
  void clean() {
    TestDb.clean(jdbc);
  }

  @Test
  void rotationMovesEveryStoredSecretToTheNewKey() {
    SecretCipher oldKey = new SecretCipher(key(3));
    jdbc.sql("INSERT INTO access_groups(id, name) VALUES ('tg-rot', 'Rotation')").update();
    jdbc.sql("INSERT INTO group_tokens(group_id, token_enc) VALUES ('tg-rot', :t)").param("t", oldKey.encrypt("search-token", "group-tg-rot")).update();

    SecretCipher rotating = new SecretCipher(new EnvironmentKeyProvider(key(4), key(3)));
    SecretRewrap.Result result = new SecretRewrap(jdbc, rotating, mapper, transactions, true).rewrapAll();
    assertThat(result.moved()).isEqualTo(1);

    byte[] stored = jdbc.sql("SELECT token_enc FROM group_tokens WHERE group_id = 'tg-rot'").query((rs, i) -> rs.getBytes(1)).single();
    assertThat(SecretCipher.keyIdOf(stored)).contains(rotating.currentKeyId());
    assertThat(new SecretCipher(key(4)).decrypt(stored, "group-tg-rot")).isEqualTo("search-token");
    assertThat(new SecretRewrap(jdbc, rotating, mapper, transactions, true).rewrapAll().moved()).isZero();
  }
}
