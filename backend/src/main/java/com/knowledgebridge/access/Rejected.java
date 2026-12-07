package com.knowledgebridge.access;

/** An administration request that was understood but refused; the message is a stable reason code for the SPA. */
public class Rejected extends RuntimeException {
  public Rejected(String reason) {
    super(reason, null, false, false);
  }
}
