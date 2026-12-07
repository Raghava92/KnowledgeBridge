package com.knowledgebridge.gbrain;

/**
 * One retrieved chunk. The slug is kb-&lt;documentId&gt; for an item's first section and kb-&lt;documentId&gt;-s&lt;n&gt; for
 * its later sections; the group is the GBrain source it came from.
 */
public record Passage(String group, String slug, long chunkId, String text, double score) {
  private static final java.util.regex.Pattern SECTION_SLUG =
      java.util.regex.Pattern.compile("^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})-s\\d+$");

  /** The item this passage belongs to, whichever of its section pages it came from. */
  public String documentId() {
    String id = slug.startsWith(GbrainIndex.SLUG_PREFIX) ? slug.substring(GbrainIndex.SLUG_PREFIX.length()) : slug;
    var section = SECTION_SLUG.matcher(id);
    return section.matches() ? section.group(1) : id;
  }

  /** The section number inside its item: 0 for the first page. */
  public int section() {
    String id = slug.startsWith(GbrainIndex.SLUG_PREFIX) ? slug.substring(GbrainIndex.SLUG_PREFIX.length()) : slug;
    var section = SECTION_SLUG.matcher(id);
    return section.matches() ? Integer.parseInt(id.substring(id.lastIndexOf("-s") + 2)) : 0;
  }
}
