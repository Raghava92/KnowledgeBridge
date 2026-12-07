package com.knowledgebridge.knowledge;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import tools.jackson.core.JacksonException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * A person, project or team tag entered with a knowledge item (frontend knowledgeTagSchema). Tags are stored with the
 * document, written into its indexed text so search finds items by name, alias, team or project, and matched against
 * questions when entity search is on.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonIgnoreProperties(ignoreUnknown = true)
public record EntityTag(String name, String kind, String email, String phone, List<String> aliases, List<String> teams,
    List<String> projects) {
  public static final int MAX_TAGS = 50;
  private static final Set<String> KINDS = Set.of("person", "project", "team");
  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final TypeReference<List<EntityTag>> LIST = new TypeReference<>() {};

  private static String text(String value, int max, boolean required) {
    String v = value == null ? "" : value.strip();
    if ((required && v.isEmpty()) || v.length() > max) throw new IllegalArgumentException("entities");
    return v.isEmpty() ? null : v;
  }

  private static List<String> texts(List<String> values) {
    if (values == null || values.isEmpty()) return null;
    if (values.size() > 20) throw new IllegalArgumentException("entities");
    List<String> out = new ArrayList<>();
    for (String v : values) out.add(text(v, 120, true));
    return out;
  }

  /** Validated copy; rejects anything the frontend schema would not have produced. */
  public static List<EntityTag> sanitize(List<EntityTag> tags) {
    if (tags == null || tags.isEmpty()) return List.of();
    if (tags.size() > MAX_TAGS) throw new IllegalArgumentException("entities");
    List<EntityTag> out = new ArrayList<>();
    for (EntityTag tag : tags) {
      if (tag == null || !KINDS.contains(tag.kind())) throw new IllegalArgumentException("entities");
      String email = text(tag.email(), 254, false);
      if (email != null && !email.contains("@")) throw new IllegalArgumentException("entities");
      out.add(new EntityTag(text(tag.name(), 120, true), tag.kind(), email, text(tag.phone(), 40, false),
          texts(tag.aliases()), texts(tag.teams()), texts(tag.projects())));
    }
    return out;
  }

  public static List<EntityTag> parse(String json) {
    try {
      return json == null || json.isBlank() ? List.of() : MAPPER.readValue(json, LIST);
    } catch (JacksonException e) {
      return List.of();
    }
  }

  public static String toJson(List<EntityTag> tags) {
    try {
      return MAPPER.writeValueAsString(tags == null ? List.of() : tags);
    } catch (JacksonException e) {
      throw new IllegalStateException(e);
    }
  }

  /** Every string this tag can be called, lower-cased, for matching against a question. */
  public List<String> names() {
    List<String> out = new ArrayList<>();
    for (String v : new String[] {name, email}) if (v != null) out.add(v.toLowerCase(Locale.ROOT));
    for (List<String> list : List.of(aliases == null ? List.<String>of() : aliases, teams == null ? List.<String>of() : teams,
        projects == null ? List.<String>of() : projects)) {
      for (String v : list) out.add(v.toLowerCase(Locale.ROOT));
    }
    return out;
  }

  /** Markdown appended to the indexed page so hybrid search can find the document by its entities. */
  public static String indexSection(List<EntityTag> tags) {
    if (tags == null || tags.isEmpty()) return "";
    StringBuilder out = new StringBuilder("\n\n## Entities\n");
    for (EntityTag tag : tags) {
      out.append("- ").append(tag.name()).append(" (").append(tag.kind()).append(')');
      List<String> parts = new ArrayList<>();
      if (tag.email() != null) parts.add(tag.email());
      if (tag.phone() != null) parts.add(tag.phone());
      if (tag.aliases() != null) parts.add("also known as " + String.join(", ", tag.aliases()));
      if (tag.teams() != null) parts.add("teams: " + String.join(", ", tag.teams()));
      if (tag.projects() != null) parts.add("projects: " + String.join(", ", tag.projects()));
      if (!parts.isEmpty()) out.append(" — ").append(String.join("; ", parts));
      out.append('\n');
    }
    return out.toString();
  }
}
