export type GuideTopic = {
  id: string;
  title: string;
  summary: string;
  steps: string[];
  note?: string;
  links?: Array<{ to: string; label: string }>;
  admin?: boolean;
};
export const guideTopics: GuideTopic[] = [
  {
    id: 'security',
    title: 'Sign in and protect your account',
    summary:
      'Settings → Security keeps your personal sign-in methods in one place. These methods need the security backend before they can be used.',
    steps: [
      'Choose Password, Email code or Passkey on Login when your workspace offers it. Complete any second-factor step before entering the workspace.',
      'In Security, verify your phone with an SMS code before choosing SMS as a second factor.',
      'Set up an authenticator app by scanning its private QR code or copying its setup key. Enter the app’s code to confirm setup.',
      'Add a recovery email and verify its code. Recovery does not bypass your workspace’s MFA rules.',
      'Name a passkey and choose a device/password manager or a FIDO2 hardware security key. Ordinary USB drives cannot store usable security keys.',
      'Save your sign-in preferences after the needed methods are verified. Sensitive changes ask for a fresh security check. Never remove your last usable method.',
    ],
    note: 'Admins can require email sign-in plus MFA for everyone and restrict passkeys to verified hardware keys. These rules must be enforced by the backend; browser controls alone do not enforce them.',
    links: [{ to: '/settings?section=security', label: 'Open Security' }],
  },
  {
    id: 'start',
    title: 'Start here',
    summary: 'KnowledgeBridge helps you find answers in the company knowledge you can access.',
    steps: [
      'Open New Chat and write a clear question about your work.',
      'Choose AI for an answer with sources, or Search to find matching knowledge.',
      'Press Enter to send. Shift + Enter starts a new question at the cursor and Ctrl + Enter adds a line. Your Shortcuts setting can change the send key.',
      'Read the answer, then open its citations to check the original information.',
      'If the evidence is missing, use Request missing knowledge. A clear gap is more useful than a guess.',
    ],
    links: [{ to: '/', label: 'Start a chat' }],
  },
  {
    id: 'chat',
    title: 'AI Search and follow-ups',
    summary: 'Pick the tool that fits your question. Both modes use permitted company knowledge.',
    steps: [
      'Use the AI/Search menu above the chat to switch modes.',
      'In AI mode, choose an available model. The configured default is marked (default).',
      'Choose a tone: Balanced, Professional, Detailed, Save tokens (the shortest answer) or Cheerful; tone changes the presentation, not the evidence requirement.',
      'Turn Entity search on when people, teams or projects help explain the question.',
      'Ask follow-up questions in the same composer. Start New Chat when you want a fresh conversation.',
      'While a request is running, use Cancel if needed. Retry a failed request when the service is available.',
    ],
    note: 'A model choice or a citation alone is not proof of accuracy. Check the source when the answer matters.',
  },
  {
    id: 'evidence',
    title: 'Read answers and check sources',
    summary: 'An answer is easier to trust when you can see what supports it.',
    steps: [
      'Read the summary and any sections supplied with the answer.',
      'Open a citation to see its title, details and supporting excerpt.',
      'Choose Open source to read the original knowledge you are allowed to access.',
      'Use document controls to open supported files; download is available only when allowed.',
      'If knowledge changes or access is removed, old answer evidence may be cleared. Ask again for current information.',
    ],
    note: 'Missing or conflicting evidence should produce a knowledge gap. KnowledgeBridge should not fill that gap from model memory or the public web.',
  },
  {
    id: 'actions',
    title: 'Edit copy report and export',
    summary: 'Small actions let you keep a conversation useful without starting again.',
    steps: [
      'Use Copy on a question or answer when you need its text.',
      'Edit a question to resend it. Undo can restore the previous version.',
      'Delete a question/response or exclude a turn from export using its actions. Check the action label before choosing.',
      'Report a chat issue when an answer or citation needs review. Your question, response and concern are shared with authorized admins. Avoid unrelated personal data or credentials.',
      'Use Export below the composer. Markdown, CSV, text, PDF, DOCX and JSON are available. Exports honor removed/excluded content and cleared evidence.',
    ],
    note: 'A chat report is a concern to investigate, not automatic proof that a model is at fault.',
  },
  {
    id: 'history',
    title: 'Find and rename chat history',
    summary:
      'Your History keeps recent conversations together so you can pick up where you left off.',
    steps: [
      'Open History and search for a chat name or a question inside it.',
      'Open a chat to continue. Opening history does not automatically resend a question.',
      'Choose the pencil action to rename a chat. Use a clear name up to 120 characters.',
      'Select chats to export them together. Renamed titles appear in exports.',
      'Delete a chat or use Clear history after checking the confirmation.',
    ],
    note: 'Current history keeps up to 50 chats in this session. Reloading or signing out clears it; names follow that same lifetime.',
    links: [{ to: '/history', label: 'Open History' }],
  },
  {
    id: 'requests',
    title: 'Ask for missing knowledge',
    summary: 'A knowledge request gives an unanswered question a clear next step.',
    steps: [
      'Choose Request missing knowledge from a gap, or New request on the Knowledge requests page.',
      'Check the question, add optional context and choose an owner.',
      'Create the request, then find it using search and status filters.',
      'The assigned owner or an authorized admin can update the request.',
      'Resolve it by linking a permitted, completed source that answers the question.',
    ],
    note: 'Do not mark a gap solved with an unsupported answer or a source the requester cannot access.',
    links: [{ to: '/requests', label: 'Open Knowledge requests' }],
  },
  {
    id: 'reviews',
    title: 'Keep source knowledge current',
    summary: 'Source reviews help owners track which information needs a human check.',
    steps: [
      'Open Workspace > Reviews and choose Needs attention, Assigned to me or All tracked sources.',
      'Open a source to review its contents and supporting files.',
      'Use the available owner, due-date, reviewed and outdated controls on that source.',
      'Keep the review record current when information changes.',
      'For a concern about one answer, use a chat report instead. Admins can move between the two review queues.',
    ],
    note: 'Reviewing a source does not automatically resolve a reported chat, and resolving a chat report does not mark a source reviewed.',
    links: [{ to: '/reviews', label: 'Open Workspace > Reviews' }],
  },
  {
    id: 'plugins',
    title: 'Connect your own plugin accounts',
    summary: 'Admins choose available plugins. Each person connects their own account.',
    steps: [
      'Open Plugins to see services enabled for your workspace.',
      'Choose Connect my account for the service you use.',
      'Complete the provider authorization only through the configured connection flow.',
      'Check your connection status and account label.',
      'Use Disconnect my account when you no longer want that connection.',
    ],
    note: 'Connection buttons stay unavailable until an approved backend OAuth adapter is connected. An admin’s account is not a substitute for yours.',
    links: [{ to: '/plugins', label: 'Open Plugins' }],
  },
  {
    id: 'personal-analytics',
    title: 'Understand your own usage',
    summary: 'My analytics shows your own searches, model requests and tokens.',
    steps: [
      'Open Analytics. Employee accounts see only their own usage.',
      'Choose 7, 30 or 90 days, or all available dates.',
      'Check overall Search/AI counts and input, output and total tokens.',
      'Read the per-model breakdown and day/week/month reports.',
      'Export the loaded report if you need a copy.',
    ],
    note: 'Missing metering is unreported, not zero. Authorized admins can view an employee’s usage; employees do not receive workspace cost or speed rankings.',
    links: [{ to: '/usage', label: 'Open Analytics' }],
  },
  {
    id: 'preferences',
    title: 'Make the workspace comfortable',
    summary: 'Settings separates how the app looks from how a new chat starts.',
    steps: [
      'Appearance changes the theme, licensed local fonts, size, weight, contrast and reading/layout spacing.',
      'Icon size starts at 20 px and can be changed from 16 to 28 px.',
      'Personalization sets mode, model, tone and entity search for your next new chat. Current chats keep their existing choices.',
      'Shortcuts changes the send key and lists every keyboard shortcut: Ctrl/Command + K focuses the question, Ctrl + Q opens Query settings and Ctrl/Command + Shift + K searches everything.',
      'Category reset controls reset that group. Settings search helps you find a control.',
    ],
    note: 'Device preferences are saved per account. Clearing site storage removes them; storage failures are shown.',
    links: [
      { to: '/settings?section=appearance', label: 'Appearance' },
      { to: '/settings?section=personalization', label: 'Personalization' },
      { to: '/settings?section=shortcuts', label: 'Shortcuts' },
    ],
  },
  {
    id: 'reminders',
    title: 'Set reminders and keep notes',
    summary:
      'Due reminders appear at the bottom right and stay in Notifications. Notes open in a document editor with a toolbar.',
    steps: [
      'In the chat box type /rem "call finance" 30 sec, /rem "send report" 5 min or /rem "stand up" 1 hr and press Enter. The words sec, min and hr and the spaces matter; use 1 hr 30 min for both.',
      'Type /rem "task" without a time and choose hours, minutes and seconds in the timer that appears, then Set reminder.',
      'Quotes are optional: /rem me about the vendor call 4th Dec at 5 pm. A date without a year (4 Dec, 4th Dec, Dec 4) uses this year, or next year once that day has passed.',
      'Tag a chat or a note: type @chat or @note and pick from the list (mouse or arrow keys and Enter), for example /rem "follow up" 20 min @chat:"Leave questions" @note:"Weekly plan". The reminder then opens that chat or note.',
      'In a note, press the bell for 5, 10, 15, 20, 30 or 60 minutes, 2 or 5 hours, or a custom time in hours, minutes and seconds. You can also type /rem "task" 5 min on a line of the note and press Enter.',
      'Open Notifications in the sidebar to see every reminder and security notice with its tag and details. Clear one with its x, or clear all. Mark reminders done on the Reminders tab.',
      'Notes: use the toolbar for headings, bold, lists, to-do boxes, alignment, tables, quotes and code. Point at a link to open, copy, edit or remove it. In a table drag the grips to move rows and columns, or use + to add more.',
      'Search everything from the top of the sidebar (Ctrl + Shift + K): chats, notes, to-dos, reminders, knowledge and settings, with any words in any order.',
    ],
    links: [
      { to: '/notifications', label: 'Open Notifications' },
      { to: '/collections?tab=notebook', label: 'Open the Notebook' },
    ],
  },
  {
    id: 'commands',
    title: 'Use slash commands',
    summary: 'Type / in an empty composer to reach a setting quickly.',
    steps: [
      'Type part of the command name to filter the menu.',
      'Use arrows and Enter to choose; Escape closes the menu.',
      'Use /mode, /models and /tone for chat choices, and /rem to set a reminder.',
      'Use /theme, /fonts, /fonttype, /fontsize, /weight and /iconsize for appearance.',
      'Use /textspacing and /elementspacing for comfort, /shortcuts for sending, /usage for Analytics and /help for this guide.',
    ],
    note: 'A slash command opens a control. It does not send a question.',
    links: [{ to: '/settings?section=commands', label: 'See all slash commands' }],
  },
  {
    id: 'knowledge-admin',
    title: 'Admin manage knowledge and files',
    admin: true,
    summary: 'Admins maintain the sources that retrieval and answers rely on.',
    steps: [
      'Open Knowledge and review the source roster, status and retrieval-access filters.',
      'Add or edit notes, metadata and supported files. Check upload limits in the form before choosing files.',
      'Review staged file additions/removals and save the edit. Follow ingestion status until a source is completed.',
      'Lock retrieval when a source must stay out of Search/AI. Locking is not deletion; unlocked sources still need valid status and permissions.',
      'Use Trash and its confirmation/retention controls carefully. Source edits can invalidate old chat evidence.',
    ],
    note: 'Provider credentials, ingestion processing and access enforcement belong to the backend, not a browser-only flag.',
    links: [{ to: '/knowledge', label: 'Open Knowledge' }],
  },
  {
    id: 'models-admin',
    title: 'Admin configure and choose models',
    admin: true,
    summary: 'Manage approved API or local model instances without putting secrets in the browser.',
    steps: [
      'Add a model with its display name, provider model ID, connection format and endpoint or server deployment reference.',
      'Review generation limits and declared capabilities. Use Enabled and Available to users to control access.',
      'Set unknown, confirmed free or official provider pricing; input/output/cache rates use per-million-token units.',
      'Use Duplicate setup to make a new disabled draft. Re-enter credentials, review and save before enabling it.',
      'Set unique menu positions and save the full order. It does not change the default model.',
      'Choose a default directly, or from up to three observed fastest/cheapest models for 7/30/90 days. The picker view is remembered, but the chosen model remains a fixed default.',
    ],
    note: 'Demo rankings use fictional speeds/prices. An explicit default selection chooses a real configured instance; demo measurements are never real billing data. Price checks/alerts need backend support.',
    links: [{ to: '/models', label: 'Open AI models' }],
  },
  {
    id: 'analytics-admin',
    title: 'Admin read workspace analytics',
    admin: true,
    summary: 'Workspace totals include employees and admins; individual reports cover one person.',
    steps: [
      'Overview summarizes request health, model usage, tokens, reported costs and available timings.',
      'Activity shows queries/tokens and spending together. Select model totals, calendar reports or request records; open the optional estimator to plan a workload.',
      'Performance compares completed provider calls. Response, inference, first-token and throughput measurements are shown only when supplied.',
      'Employees lets you search by name and select one person. Costs are an admin-only addition to that person’s token report.',
      'Chat reports lets you search the reporter, filter status and review one chat. Investigate, confirm, resolve or dismiss with review notes.',
      'Use date/model filters, paged records and exports. Update reloads the snapshot; it does not clear history.',
    ],
    note: 'Costs stay separate by currency. Estimates are not invoices. Reports cover loaded records; truncated history is not the full workspace total.',
    links: [{ to: '/usage', label: 'Open Analytics' }],
  },
  {
    id: 'plugins-admin',
    title: 'Admin control plugin availability',
    admin: true,
    summary: 'Workspace configuration and personal account connections have different jobs.',
    steps: [
      'Enable or disable the plugins users may connect.',
      'Configure supported source scopes and a sync preference when the backend adapter allows it.',
      'Check actual status and last sync; configuration alone is not a working connection.',
      'Users still connect their own provider accounts. Never share your credentials as their connection.',
      'Disabling a plugin does not automatically delete previously ingested, permitted knowledge.',
    ],
    links: [{ to: '/plugins', label: 'Open Plugins' }],
  },
  {
    id: 'limits',
    title: 'Privacy service limits and troubleshooting',
    summary: 'Clear limits help you decide what to do next.',
    steps: [
      'A model needs enabled, permitted knowledge to answer. Missing evidence should show a gap.',
      'If a service fails, read its message and retry when appropriate. The app must not silently replace a failed backend with demo results.',
      'If a control is unavailable, it may need your role, a selected owner/model or a connected backend capability.',
      'Check original sources before acting on important answers. Do not paste credentials or unrelated sensitive data into chats or reports.',
      'The current local preview is not a working production backend: it does not establish real OAuth, provider inference, token billing or durable company storage.',
    ],
    note: 'Session knowledge/productivity records reset in local preview. Appearance preferences and local model metadata have different device-storage lifetimes. Your organization must define real retention and access policies.',
  },
];
export function guideText(topics: GuideTopic[]) {
  return (
    '# Guide\n\n' +
    topics
      .map(
        (topic) =>
          '## ' +
          topic.title +
          '\n\n' +
          topic.summary +
          '\n\n' +
          topic.steps.map((step, index) => index + 1 + '. ' + step).join('\n') +
          (topic.note ? '\n\nNote: ' + topic.note : ''),
      )
      .join('\n\n')
  );
}
