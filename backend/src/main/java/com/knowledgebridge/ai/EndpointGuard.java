package com.knowledgebridge.ai;

import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Locale;

/**
 * Server-side request forgery guard for admin-configured model endpoints. API hosting needs https and only public
 * addresses (checked on every address the name resolves to); local hosting is limited to loopback. The check runs
 * at save time and again before each call, and redirects are never followed by the clients.
 */
public final class EndpointGuard {
  private static volatile java.util.Set<String> remoteRuntimeHosts = java.util.Set.of();

  private EndpointGuard() {}

  /**
   * Hosts (exact names or addresses) the operator trusts to run a self-hosted model runtime on another machine, from
   * KB_LOCAL_MODEL_HOSTS. Everything else for local hosting must stay on loopback.
   */
  public static void allowRemoteRuntimeHosts(java.util.Collection<String> hosts) {
    remoteRuntimeHosts = java.util.Set.copyOf(hosts);
  }

  private static volatile boolean loopbackAllowed;

  /**
   * Lets {@link #checkUrl} accept plain http to a loopback address. Off in production (ProductionGuard refuses it); the
   * integration tests switch it on because their fake provider listens on localhost.
   */
  public static void allowLoopback(boolean allowed) {
    loopbackAllowed = allowed;
  }

  /**
   * Guards one outbound request URL (plugin APIs and any URL a provider returns): https only, no credentials in the URL, and
   * every address the name resolves to must be public. Throws {@link EndpointRejected}. A name that changes its answer between
   * this check and the connection is a residual window that only a pinned connection could close.
   */
  public static void checkUrl(URI uri) {
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
    if (uri.getHost() == null || uri.getUserInfo() != null) throw new EndpointRejected("endpoint");
    InetAddress[] addresses;
    try {
      addresses = InetAddress.getAllByName(uri.getHost());
    } catch (UnknownHostException e) {
      throw new EndpointRejected("unresolvable-host");
    }
    for (InetAddress address : addresses) {
      boolean loopback = loopbackAllowed && address.isLoopbackAddress();
      if (!loopback && !isPublic(address)) throw new EndpointRejected("non-public-address");
      if (!scheme.equals("https") && !(scheme.equals("http") && loopback)) throw new EndpointRejected("https-required");
    }
  }

  public static class EndpointRejected extends RuntimeException {
    public EndpointRejected(String reason) {
      super(reason, null, false, false);
    }
  }

  /** Returns the normalized base URL (no trailing slash) or throws {@link EndpointRejected}. */
  public static String check(String endpoint, String hosting) {
    if (endpoint == null || endpoint.isBlank() || endpoint.length() > 500) throw new EndpointRejected("endpoint");
    URI uri;
    try {
      uri = URI.create(endpoint.strip());
    } catch (IllegalArgumentException e) {
      throw new EndpointRejected("endpoint");
    }
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
    if (uri.getHost() == null || uri.getUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null) {
      throw new EndpointRejected("endpoint");
    }
    boolean local = "local".equals(hosting);
    if (local ? !(scheme.equals("http") || scheme.equals("https")) : !scheme.equals("https")) {
      throw new EndpointRejected(local ? "scheme" : "https-required");
    }
    InetAddress[] addresses;
    try {
      addresses = InetAddress.getAllByName(uri.getHost());
    } catch (UnknownHostException e) {
      throw new EndpointRejected("unresolvable-host");
    }
    boolean trusted = local && remoteRuntimeHosts.contains(uri.getHost().toLowerCase(Locale.ROOT));
    for (InetAddress address : addresses) {
      if (trusted ? address.isAnyLocalAddress() || address.isMulticastAddress()
          : local ? !address.isLoopbackAddress() : !isPublic(address)) {
        throw new EndpointRejected(local ? "local-must-be-loopback" : "non-public-address");
      }
    }
    String normalized = uri.toString().strip();
    return normalized.endsWith("/") ? normalized.substring(0, normalized.length() - 1) : normalized;
  }

  static boolean isPublic(InetAddress a) {
    if (a.isAnyLocalAddress() || a.isLoopbackAddress() || a.isLinkLocalAddress() || a.isSiteLocalAddress() || a.isMulticastAddress()) {
      return false;
    }
    byte[] b = a.getAddress();
    if (a instanceof Inet4Address) {
      int first = b[0] & 0xff;
      int second = b[1] & 0xff;
      if (first == 0 || first >= 240) return false;                       // "this network", reserved, broadcast
      if (first == 100 && second >= 64 && second <= 127) return false;    // carrier-grade NAT
      if (first == 192 && second == 0 && (b[2] & 0xff) == 0) return false; // IETF protocol assignments
      if (first == 198 && (second == 18 || second == 19)) return false;    // benchmarking
      return true;
    }
    if (a instanceof Inet6Address) {
      if ((b[0] & 0xfe) == 0xfc) return false;                              // unique local fc00::/7
      boolean mapped = true;                                                // ::ffff:a.b.c.d reaching IPv4 space
      for (int i = 0; i < 10; i++) mapped &= b[i] == 0;
      if (mapped && (b[10] & 0xff) == 0xff && (b[11] & 0xff) == 0xff) {
        try {
          return isPublic(InetAddress.getByAddress(new byte[] {b[12], b[13], b[14], b[15]}));
        } catch (UnknownHostException e) {
          return false;
        }
      }
    }
    return true;
  }
}
