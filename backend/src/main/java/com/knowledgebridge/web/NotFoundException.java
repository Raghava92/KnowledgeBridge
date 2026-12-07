package com.knowledgebridge.web;

public class NotFoundException extends RuntimeException {
  public NotFoundException() {
    super("not found", null, false, false);
  }
}
