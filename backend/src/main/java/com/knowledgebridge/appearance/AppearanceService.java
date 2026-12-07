package com.knowledgebridge.appearance;

import java.util.HashMap;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * Display names and icons that administrators give AI models and plugins. An icon is one of three things: absent
 * (automatic, chosen by the app from the item's name and settings), {@code icon:<name>} for a built-in symbol, or a
 * small uploaded image as a {@code data:image/...;base64,} URL. Uploaded images are only ever drawn with an image
 * element, never inlined into the page, so an SVG cannot run script.
 */
@Service
public class AppearanceService {
  /** A model's or plugin's name and icon; either may be null, meaning "use the default". */
  public record Look(String name, String icon) {}

  /** The kinds of thing that can be given a look. */
  public enum Kind { MODEL, PLUGIN }

  /** Rejected input, with a stable code the client turns into a message. */
  public static final class InvalidLook extends RuntimeException {
    private final String code;

    InvalidLook(String code) {
      super(code);
      this.code = code;
    }

    /** The stable error code. */
    public String code() {
      return code;
    }
  }

  static final int MAX_IMAGE_BYTES = 48 * 1024;
  private static final Pattern BUILT_IN = Pattern.compile("^icon:[a-z][a-z0-9-]{0,31}$");
  private static final Pattern IMAGE = Pattern.compile("^data:image/(png|jpeg|webp|svg\\+xml);base64,[A-Za-z0-9+/]+=*$");

  private final JdbcClient jdbc;

  /** Plain wiring. */
  public AppearanceService(JdbcClient jdbc) {
    this.jdbc = jdbc;
  }

  /** Every look of one kind, by reference (a model id or a plugin's provider key). One query. */
  public Map<String, Look> all(Kind kind) {
    Map<String, Look> out = new HashMap<>();
    jdbc.sql("SELECT ref, display_name, icon FROM appearance WHERE kind = :k").param("k", key(kind))
        .query((rs, i) -> out.put(rs.getString("ref"), new Look(rs.getString("display_name"), rs.getString("icon"))))
        .list();
    return out;
  }

  /**
   * Saves a name and icon; blank values go back to the default and a look with neither is removed. Throws
   * {@link InvalidLook} for a name over 60 characters, an unknown icon form, or an image over 48 KB.
   */
  public Look set(Kind kind, String ref, String name, String icon) {
    String cleanName = name == null || name.isBlank() ? null : name.strip();
    String cleanIcon = icon == null || icon.isBlank() ? null : icon.strip();
    if (ref == null || ref.isBlank() || ref.length() > 120) throw new InvalidLook("invalid-ref");
    if (cleanName != null && cleanName.length() > 60) throw new InvalidLook("name-too-long");
    if (cleanIcon != null) validateIcon(cleanIcon);
    if (cleanName == null && cleanIcon == null) {
      jdbc.sql("DELETE FROM appearance WHERE kind = :k AND ref = :r").param("k", key(kind)).param("r", ref).update();
      return new Look(null, null);
    }
    jdbc.sql("""
        INSERT INTO appearance(kind, ref, display_name, icon) VALUES (:k, :r, :n, :i)
        ON CONFLICT (kind, ref) DO UPDATE SET display_name = :n, icon = :i, updated_at = now()""")
        .param("k", key(kind)).param("r", ref).param("n", cleanName).param("i", cleanIcon).update();
    return new Look(cleanName, cleanIcon);
  }

  private static void validateIcon(String icon) {
    if (BUILT_IN.matcher(icon).matches()) return;
    if (!IMAGE.matcher(icon).matches()) throw new InvalidLook("invalid-icon");
    int payload = icon.length() - icon.indexOf(',') - 1;
    if (payload / 4L * 3 > MAX_IMAGE_BYTES) throw new InvalidLook("icon-too-large");
  }

  private static String key(Kind kind) {
    return kind == Kind.MODEL ? "model" : "plugin";
  }
}
