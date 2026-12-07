package com.knowledgebridge.ai;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Reads the outbound-request setting once at start-up and hands it to {@link EndpointGuard}. */
@Component
public class EgressPolicy {
  public EgressPolicy(@Value("${kb.egress.allow-loopback:false}") boolean allowLoopback) {
    EndpointGuard.allowLoopback(allowLoopback);
  }
}
