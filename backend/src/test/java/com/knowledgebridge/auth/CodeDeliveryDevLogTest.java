package com.knowledgebridge.auth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import tools.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.javamail.JavaMailSender;

/** In local development codes can be written to the log instead of sent; everywhere else a missing provider means "unavailable". */
class CodeDeliveryDevLogTest {
  @SuppressWarnings("unchecked")
  private CodeDelivery delivery(boolean devLog) {
    return new CodeDelivery(mock(ObjectProvider.class), new ObjectMapper(), "", "", "", "", "", "https://api.twilio.com", devLog);
  }

  @Test
  void withDevLogOnBothChannelsAreAvailableAndSendingOnlyLogs() {
    CodeDelivery dev = delivery(true);
    assertThat(dev.emailAvailable()).isTrue();
    assertThat(dev.smsAvailable()).isTrue();
    dev.sendEmail("a@example.com", "Subject", "Your code is 123456");
    dev.sendSms("+12025550123", "Your code is 123456");
  }

  @Test
  void withoutDevLogAndWithoutProvidersNothingIsAvailableAndSendingFails() {
    CodeDelivery plain = delivery(false);
    assertThat(plain.emailAvailable()).isFalse();
    assertThat(plain.smsAvailable()).isFalse();
    assertThatThrownBy(() -> plain.sendEmail("a@example.com", "Subject", "text")).isInstanceOf(CodeDelivery.DeliveryFailed.class);
    assertThatThrownBy(() -> plain.sendSms("+12025550123", "text")).isInstanceOf(CodeDelivery.DeliveryFailed.class);
    assertThat(mock(JavaMailSender.class)).isNotNull();
  }
}
