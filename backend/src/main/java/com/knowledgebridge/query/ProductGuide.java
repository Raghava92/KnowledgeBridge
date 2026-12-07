package com.knowledgebridge.query;

import java.util.List;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * Step-by-step help for using KnowledgeBridge itself ("how do I add knowledge?", "how can I set a reminder?"), answered
 * from this fixed guide instead of the company knowledge base, so the steps always match the app. Administration topics
 * are given only to administrators; anyone else is told who can do it and what they can do instead.
 */
public final class ProductGuide {
  private ProductGuide() {}

  /** One guide topic: who may follow it, the words that select it, and its steps. */
  public record Topic(String title, boolean adminOnly, Pattern words, List<String> steps) {}

  private static final int FLAGS = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
  /** A request for instructions: "how do I", "how to", "steps to", "where can I", "guide me", "show me how". */
  private static final Pattern ASKS_HOW = Pattern.compile("\\b(?:how\\s+(?:do|can|could|should|would)\\s+(?:i|we|one)|how\\s+to|"
      + "steps?\\s+(?:to|for)|where\\s+(?:do|can)\\s+i|guide\\s+me|show\\s+me\\s+how|walk\\s+me\\s+through|help\\s+me\\s+(?:to\\s+)?"
      + "(?:add|create|set|connect|change|upload|invite|find|use|remove|delete|turn))\\b", FLAGS);

  private static Topic topic(String title, boolean adminOnly, String words, String... steps) {
    return new Topic(title, adminOnly, Pattern.compile(words, FLAGS), List.of(steps));
  }

  static final List<Topic> TOPICS = List.of(
      topic("Add knowledge", true, "\\b(?:add|upload|import|put)\\b.{0,30}\\b(?:knowledge|files?|documents?|docs?|pdfs?|videos?|recordings?|"
          + "audio|transcripts?|folders?)\\b",
          "Open **Knowledge** in the sidebar and choose **Add knowledge**.",
          "Choose **Upload knowledge**: **Files, one item each**, **Files as one item**, **Folders**, or **From your apps**. You can also drop files or folders on the box.",
          "Keep adding files or folders until the batch holds everything; each file becomes its own item and folders keep their structure.",
          "Pick where it goes in **Save in folder** (or **Add inside** for a batch); open **More options** to choose who can read it.",
          "Select **Add knowledge** (or **Add N files**). Processing shows in the Status column; recordings are transcribed first."),
      topic("Organise knowledge in folders", true, "\\b(?:create|make|add|new|move|organi[sz]e)\\b.{0,20}\\b(?:folders?|sub-?folders?)\\b",
          "Open **Knowledge** and choose **New folder**; name it and save.",
          "To move items, tick them in the list and choose **Move to folder** in the bar at the bottom.",
          "In the dialog, open a folder or choose **New folder** or **New subfolder**, then select **Move**."),
      topic("Add a person", true, "\\b(?:add|invite|create|onboard)\\b.{0,20}\\b(?:users?|people|persons?|employees?|members?|accounts?|admins?|administrators?)\\b",
          "Open **Access** and stay on **People**.",
          "Choose **Add person**, then enter the name, work email, role (User or Administrator) and groups.",
          "Select **Add person**. They can sign in with the methods your workspace allows.",
          "To let a whole company domain join on its own, use **Access › Domains** instead."),
      topic("Create a group", true, "\\b(?:add|create|make|new)\\b.{0,20}\\bgroups?\\b|\\bgroup\\s+access\\b",
          "Open **Access › Groups** and choose **Add group**.",
          "Enter a name and an optional description, then select **Create group**.",
          "Open the group's actions (**⋮**) and choose **People in this group** to add members.",
          "Put knowledge in the group from **Knowledge › Add knowledge › More options**."),
      topic("Let a company domain join", true, "\\b(?:domains?|email\\s+domain)\\b",
          "Open **Access › Domains** and choose **Add domain**.",
          "Enter the domain (for example example.com) and the group people join, then select **Add domain**.",
          "People at that domain can now sign in with an email code; their account is created the first time."),
      topic("Set up single sign-on", true, "\\b(?:single\\s+sign-?on|sso|google\\s+sign-?in|microsoft\\s+sign-?in|okta)\\b",
          "Open **Access › Single sign-on**, open the provider's actions (**⋮**) and choose **Set up**.",
          "Copy the **Redirect URI** and register a web application with that provider using it.",
          "Enter the client ID and client secret (and the tenant ID for Microsoft, or your Okta domain), then **Save**.",
          "Switch the provider **On**. It appears on the sign-in page."),
      topic("Manage a person's access", true, "\\b(?:freeze|unfreeze|disable|lock|unlock|reset|remove|delete|trash)\\b.{0,25}\\b(?:users?|people|persons?|accounts?|passwords?|members?)\\b",
          "Open **Access › People** and find the person (search, status, role or group filters).",
          "Open their actions (**⋮**): **Edit person**, **Set a new password**, **Reset sign-in methods**, **Sign out everywhere**, **Freeze account** or **Move to Trash**.",
          "Freezing signs them out at once and blocks every sign-in method until you unfreeze it."),
      topic("Add an AI model", true, "\\b(?:add|connect|configure|set\\s*up|change|switch)\\b.{0,25}\\b(?:ai\\s+)?(?:models?|llms?|api\\s+keys?|openrouter|openai|ollama)\\b"
          + "|\\bdefault\\s+model\\b",
          "Open **AI models** and choose **Add model**.",
          "Pick the provider and the model, and paste its API key (local models need none).",
          "Optional: adjust parameters or enter prices; OpenRouter and local models are priced automatically.",
          "Save. The model is tested at once. Use **Defaults** to choose the model everyone starts with."),
      topic("Add a plugin", true, "\\b(?:add|create|connect|configure|set\\s*up)\\b.{0,25}\\b(?:plugins?|integrations?|connectors?|mcp|api)\\b",
          "Open **Plugins** and choose **Add plugin** (or **Configure** on a built-in one).",
          "Enter a name, then choose the connection: **API** (reads a JSON list into Knowledge) or **MCP server** (tools the assistant can use).",
          "Fill in the connection fields and select **Add plugin**; it is switched on at once.",
          "You can set up both connections; the one marked **In use** runs and the other is a backup."),
      topic("See analytics", false, "\\b(?:analytics|usage|tokens?|costs?|spend(?:ing)?)\\b",
          "Open **Analytics** in the sidebar.",
          "Pick a period (24h to All) and filter by text, model, result or token size.",
          "**Overview** shows tokens, cost and activity by day; **Requests** lists each request, and the ⓘ button opens all of its details.",
          "Administrators also see **Models**, **People**, **Health** and **Activity** for the whole workspace."),
      topic("Tune search quality", true, "\\b(?:search\\s+quality|re-?index|index|reranker|re-?ranking|minimum\\s+score|section\\s+indexing)\\b",
          "Open **Knowledge › Index & search**.",
          "Turn **Section indexing**, **Local reranker** and **AI reranking** on or off, and set the **Minimum score**.",
          "Rebuild the search index after changing section indexing."),
      topic("Ask about specific knowledge", false, "\\b(?:tag|@|scope|limit|only)\\b.{0,25}\\b(?:folders?|files?|plugins?|sources?|search)\\b",
          "In the chat box, type **@** or use the folder button to tag a folder, a file or a plugin.",
          "Ask your question; the search stays inside what you tagged.",
          "Remove a tag with its **×** to search all knowledge again."),
      topic("Use query settings", false, "\\b(?:deep\\s+think|exact\\s+pattern|inside\\s+files|regex|query\\s+settings|tone)\\b",
          "Select the gear button in the chat box.",
          "Turn on **Deep think** for hard questions, **Inside files** for full-text search, or **Exact pattern** for exact codes and regular expressions.",
          "Pick a response tone; the setting applies to this chat."),
      topic("Set a reminder", false, "\\b(?:reminders?|remind\\s+me|alerts?|notifications?)\\b",
          "Open **Notifications › Reminders**.",
          "Write what to remember, and use **Link to** to attach chats, notes, knowledge, plugins or pages (add as many as you need).",
          "Choose **In a while** or **At a time**, then **Set reminder**. You also get a desktop notification when it is due."),
      topic("Save answers and notes", false, "\\b(?:save|bookmark|notes?|notebook)\\b",
          "Select the bookmark button on a question or answer to save it.",
          "Open **Collections › Notebook** to read, edit or organise saved answers and notes, or to write a new note."),
      topic("Request missing knowledge", false, "\\b(?:request|missing\\s+knowledge|ask\\s+a\\s+teammate)\\b",
          "When an answer says more evidence is needed, choose **Request missing knowledge**.",
          "Or open **Collections › Requests** and create a request: the question, context and the teammate who should answer."),
      topic("Connect your apps", false, "\\b(?:connect|link)\\b.{0,25}\\b(?:account|apps?|plugins?|slack|teams|google\\s+drive|github|gmail|outlook)\\b",
          "Open **Plugins**: every plugin an administrator switched on is listed.",
          "Choose **Connect account** to sign in to your own account in one click, or **Ask with it** to start a chat about that plugin."),
      topic("Export a chat", false, "\\b(?:export|download|share)\\b.{0,20}\\b(?:chats?|conversations?|answers?|history)\\b",
          "In a chat, open **Export** at the top and pick a format.",
          "Or open **Collections › History**, tick chats, and use **Export**."),
      topic("Secure your account", false, "\\b(?:password|passkeys?|two-?factor|2fa|authenticator|backup\\s+codes?|security)\\b",
          "Open **Settings › Security**.",
          "Change your password, add an authenticator app or a passkey, and create backup codes.",
          "Keep backup codes somewhere safe: they let you back in if you lose your phone."),
      topic("Change the look", false, "\\b(?:theme|dark\\s+mode|light\\s+mode|font|appearance|blur)\\b",
          "Open **Settings › Appearance**.",
          "Choose the theme, blur, font, icon set and spacing; changes apply at once."));

  /**
   * The guide topic a how-to message asks about, if it is about using this app. A topic the asker may follow wins over an
   * administration topic that matches the same words ("connect my Slack" is a person's own connection, not a new plugin).
   */
  public static Optional<Topic> match(String message, boolean admin) {
    String text = message == null ? "" : message.strip();
    if (text.isEmpty() || text.length() > 300 || !ASKS_HOW.matcher(text).find()) return Optional.empty();
    List<Topic> found = TOPICS.stream().filter(topic -> topic.words().matcher(text).find()).toList();
    return found.stream().filter(topic -> admin || !topic.adminOnly()).findFirst().or(() -> found.stream().findFirst());
  }

  /** The topic's steps as a numbered Markdown list, or for someone who may not follow them, who can and what to do. */
  public static String answer(Topic topic, boolean admin) {
    if (topic.adminOnly() && !admin) {
      return "**" + topic.title() + "** is done by an administrator in KnowledgeBridge. Ask your administrator, or use "
          + "**Request missing knowledge** when the knowledge you need is not there yet.\n\nYou can ask questions about any "
          + "knowledge you can read, tag folders with **@**, and save answers to your Notebook.";
    }
    StringBuilder out = new StringBuilder("**" + topic.title() + "**\n\n");
    for (int i = 0; i < topic.steps().size(); i++) out.append(i + 1).append(". ").append(topic.steps().get(i)).append('\n');
    return out.toString().strip();
  }
}
