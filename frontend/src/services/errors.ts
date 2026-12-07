/** An HTTP failure as the axios library raises it; only the fields read below. */
type HttpFailure = {
  isAxiosError: true;
  code?: string;
  response?: { status?: number; data?: unknown };
};

/**
 * The same test as axios.isAxiosError, written out so that builds which never send a request (the demo) do not carry
 * the HTTP library just to recognise its errors.
 */
function isHttpFailure(error: unknown): error is HttpFailure {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { isAxiosError?: unknown }).isAxiosError === true
  );
}

export type ServiceErrorCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'not-found'
  | 'validation'
  | 'network'
  | 'timeout'
  | 'unavailable'
  | 'server'
  | 'invalid-response'
  | 'cancelled'
  | 'unexpected'
  | 'embedding-unavailable'
  | 'model-test-failed'
  | 'credential-required'
  | 'provider-authentication-failed'
  | 'provider-access-denied'
  | 'provider-credits-exhausted'
  | 'provider-rate-limited'
  | 'provider-request-rejected'
  | 'provider-output-invalid'
  | 'provider-output-limit'
  | 'provider-unavailable'
  | 'group-budget-reached';

const messages: Record<ServiceErrorCode, string> = {
  unauthenticated: 'Your session is unavailable. Please sign in again.',
  forbidden: 'You do not have permission to perform this action.',
  'not-found': 'The requested information could not be found.',
  validation: 'Check your information and try again.',
  network: 'Could not connect. Check your connection and try again.',
  timeout: 'The request timed out. Please try again.',
  unavailable: 'The service is temporarily unavailable. Please try again later.',
  server: 'The server could not complete the request.',
  'invalid-response': 'The service returned information we could not read.',
  cancelled: 'The request was cancelled.',
  unexpected: 'Something unexpected interrupted the request.',
  'embedding-unavailable':
    'The embedding runtime is unavailable or needs retesting. In AI Models, use keywords only to continue normal Search and AI answers, or reconnect and test the runtime.',
  'model-test-failed':
    'The connection test did not return the required response. Check the model identifier, runtime or API key, and structured-output support for generation models.',
  'credential-required':
    'Changing API providers requires a new API key. Enter the key for the selected provider and save again.',
  'provider-authentication-failed':
    'The AI provider rejected the API key. Replace it in AI Models and test the connection.',
  'provider-access-denied':
    'The AI provider denied this request. Check the key permissions and provider restrictions.',
  'provider-credits-exhausted':
    'The AI provider reports insufficient credits or an API key spending limit. Check your provider account.',
  'provider-rate-limited': 'The AI provider rate limit was reached. Wait before trying again.',
  'provider-request-rejected':
    'The AI provider rejected the request. In AI models, open this model, check that Provider holds the provider’s exact model id (for OpenRouter: anthropic/claude-haiku-5.5), then test the connection.',
  'provider-output-invalid':
    'The AI provider returned an invalid evidence selection. No unsupported answer was displayed.',
  'provider-output-limit':
    'The AI response reached its output limit. Try the Save tokens tone or increase maximum output tokens in AI Models.',
  'provider-unavailable':
    'The AI provider could not complete the request. Check the provider connection and try again later.',
  'group-budget-reached':
    'Your group has used its AI spending limit for this month. Ask an administrator to raise it, or wait until next month.',
};

// Fixed, human-readable messages for the stable reason codes the backend returns with a 400.
// Only codes listed here are shown; any other server text is never exposed.
const reasonMessages: Record<string, string> = {
  'plugin-off': 'An administrator has not switched this plugin on yet.',
  'client-id': 'Enter the client ID exactly as the provider shows it.',
  'client-secret': 'Enter the client secret, up to 500 characters.',
  directory:
    'Enter the directory (tenant) ID or a domain such as contoso.onmicrosoft.com, or leave it blank.',
  tenant:
    'Enter the Microsoft directory (tenant) ID, a GUID such as 0f3c2a1b-9d8e-4c7b-a6f5-e4d3c2b1a090.',
  'okta-domain': 'Enter your Okta domain, such as example.okta.com.',
  'secret-key-missing': 'Set KB_SECRET_KEY on the server before storing a client secret.',
  'audit-range': 'Choose a start and an end date for the audit export, with the start first.',
  'audit-range-too-large':
    'That period has more than 100,000 audit entries. Export a shorter period.',
  'webhook-events': 'Choose at least one event for this webhook.',
  'too-many': 'The limit has been reached. Remove one before adding another.',
  'budget-limit-invalid': 'Enter a spending limit of zero or more.',
  'budget-currency-invalid': 'Enter a three-letter currency code, such as USD or EUR.',
  'tool-not-allowed': 'An administrator has not allowed this tool on that server.',
  'tool-not-found': 'That server no longer offers this tool. Refresh its tool list.',
  'archive-empty': 'The archive has no files that can be added.',
  'archive-encrypted':
    'Password-protected archives cannot be opened. Upload the files without a password.',
  'archive-too-large': 'The archive is too large once unpacked. Split it into smaller archives.',
  'archive-too-many-files': 'The archive has too many files. Split it into smaller archives.',
  'archive-unsupported': 'Upload a .zip, .7z, .tar.xz or .tar.bz2 archive.',
  'group-preparing': 'This group is still being prepared for search. Try again in a minute.',
  incomplete: 'Fill in every field before switching this provider on.',
  email: 'Enter a valid email address.',
  'email-in-use': 'That email address is already in use.',
  name: 'Enter a name of up to 120 characters.',
  role: 'Choose a valid role.',
  'unknown-group': 'That access group does not exist.',
  url: 'Use a public https:// address.',
  field: 'Use a field name (title) or a JSON pointer (/fields/summary).',
  header: 'A key header is letters, digits and dashes, for example Authorization.',
  group: 'Choose groups that exist.',
  homepage: 'Use a home page address that starts with https://.',
  'needs-mcp': 'Add an MCP server URL before making MCP the active connection.',
  'needs-api': 'Add an API list URL before making API the active connection.',
  'mcp-active':
    'This plugin uses its MCP connection, so it does not sync. Make API the active connection to sync.',
  'unknown-plugin': 'That plugin no longer exists.',
  'name-taken': 'Choose a different name.',
  'needs-connection': 'Set up an API or an MCP connection (or both) before adding the plugin.',
  regex: 'Invalid or too slow pattern. Avoid nested repeats such as (a+)+, look-arounds and \\1.',
  'too-short': 'Use at least 12 characters.',
  'already-set-up': 'This workspace already has an administrator. Sign in instead.',
  'setup-token': 'The setup token is not right. Ask the person who installed the server.',
  'setup-token-locked': 'Too many wrong setup tokens. Try again in 15 minutes.',
  'setup-token-not-configured':
    'The first administrator can be created only after the operator sets KB_SETUP_TOKEN on the server.',
  'email-taken': 'An account with this email already exists.',
  'demo-not-seeded':
    'The demo accounts are not there yet. Restart the server with the dev profile.',
  'too-long': 'Use 75 characters or fewer.',
  'bad-character':
    'Use only letters, numbers and these symbols: ! @ # $ % ^ & * ( ) - _ = + [ ] { } ; : , . ? / ~ (no spaces or quotes).',
  'needs-lowercase': 'Add a lower-case letter.',
  'needs-uppercase': 'Add an upper-case letter.',
  'needs-number': 'Add a number.',
  'needs-symbol': 'Add a symbol, for example ! or #.',
  'setup-incomplete':
    'Finish the security setup first (authenticator, passkey, recovery email, recovery number and backup codes). Then reminders can be switched off.',
  'second-factor-locked':
    'Your workspace requires a second factor for every sign-in method, so it cannot be switched off.',
  'too-common': 'Choose a less predictable password.',
  'contains-account-name': 'The password must not contain the account name.',
  'current-password-incorrect': 'The current password is incorrect.',
  'sign-in-again':
    'Your account has no password to type. Sign out and sign in again, then repeat this.',
  'same-as-current': 'Choose a password different from the current one.',
  'cannot-change-own-access': 'You cannot disable or demote your own account.',
  'last-admin': 'The last administrator cannot be disabled or demoted.',
  'api-key-required': 'Enter an API key for this connection.',
  'library-not-empty': 'Sample documents can be added only while the library is empty.',
  'unknown-job': 'That maintenance job does not exist.',
  'api-key-not-used': 'This connection does not use an API key.',
  'endpoint-https-required': 'API endpoints must use https.',
  'endpoint-non-public-address': 'The endpoint must be a public internet address.',
  'endpoint-local-must-be-loopback':
    'Local models must run on this computer (127.0.0.1) or on a host listed in KB_LOCAL_MODEL_HOSTS.',
  'cache-lifetime': 'Choose Always or a lifetime of up to 720 hours.',
  'library-full': 'You have reached the limit of 500 saved items. Remove some to add more.',
  'models-folder-not-configured':
    'Set KB_MODELS_DIR to the folder that holds your model files, then restart the backend.',
  'runtime-command-not-configured':
    'Set KB_OLLAMA_COMMAND so the backend can register model files with the runtime.',
  'weights-not-found': 'That model file is not in the models folder (it may have been moved).',
  'import-in-progress': 'Another model import is still running. Wait for it to finish.',
  'endpoint-unresolvable-host': 'The endpoint host could not be found.',
  'authenticated-connections-need-https': 'Connections that use an API key must use https.',
  'protocol-not-supported': 'That connection format is not supported yet.',
  'embedding-models-are-configured-in-gbrain':
    'Embedding models are configured in GBrain, not here.',
  'provider-model': 'Enter the exact model identifier from your provider.',
  'model-unavailable': 'That model is not available.',
  'group-id': 'Use 2-31 lowercase letters, digits or hyphens, starting with a letter.',
  'group-exists': 'A group with that identifier already exists.',
  'provisioning-unavailable':
    'Creating groups is not set up on this server. Ask the workspace operator.',
  'provisioning-failed':
    'The search index could not create or remove that group. Nothing was changed; try again or ask the operator.',
  'secret-storage-unavailable': 'Secret storage is not configured on this server.',
  'system-group': 'The shared group cannot be changed or deleted.',
  'group-not-empty': 'Move or delete the documents in this group first (including those in Trash).',
  confirmation: 'The confirmation text did not match.',
  'password-off-needs-setup':
    'Add a passkey, a recovery email, a recovery number and an authenticator app first. Then password sign-in can be turned off.',
  'needed-for-passkey-sign-in':
    'Password sign-in is off, so this method is needed to get back in. Turn password sign-in on first, or add its replacement.',
  'last-second-factor':
    'Keep at least one second factor (authenticator app or SMS number). Add another before removing this one.',
  'resend-too-soon': 'A code was sent a moment ago. Wait a minute before asking for another.',
  'recovery-only':
    'A new password can only be set from a recovery session. Use Recover your account on the sign-in page.',
  'passkey-invalid':
    'The passkey could not be verified. Open the app at the address your administrator configured for passkeys and try again; the server log names the exact check that failed.',
  'passkey-not-hardware':
    'That passkey is stored in a password manager or on this device, not on a hardware security key. Choose "Password manager or this device".',
  'unknown-person': 'That person no longer exists.',
  'same-group': 'Choose a different group to move people to.',
  'nobody-selected': 'Select at least one person.',
  'cannot-delete-yourself': 'You cannot delete your own account.',
  busy: 'Re-indexing or indexing is already running. Wait for it to finish.',
  description: 'Use 500 characters or fewer for the description.',
  pricing:
    'Check the rates: use non-negative numbers, a three-letter currency, an https rate-card link and a date.',
  'report-capacity': 'The report queue is full. Ask an administrator to clear resolved reports.',
  'stale-security': 'Your security settings changed elsewhere. Reload this page and try again.',
  expired: 'This request has expired. Close it and start again.',
  'totp-exists': 'An authenticator app is already set up. Remove it first to set up a new one.',
  'method-not-ready': 'Set that method up first, then choose it.',
  'last-method':
    'Keep at least one way to sign in: add a passkey before turning off password sign-in or removing your last passkey.',
  'passkey-kind-not-allowed': 'Your workspace does not allow that kind of passkey.',
  'passkey-limit': 'You have reached the maximum number of passkeys. Remove one first.',
  'passkey-exists': 'That passkey is already registered.',
  'passkey-policy': 'Allow at least one kind of passkey.',
  'users-without-second-factor':
    'Everyone needs a second factor (authenticator app, SMS code or passkey) before this rule can be switched on.',
  'second-factor-required':
    'Your workspace requires a second factor. Ask an administrator to switch the rule off briefly while you set one up.',
  unsupported_type:
    'That file type is not supported. Use PDF, DOCX, TXT, MD, CSV, JSON, VTT, SRT or an audio or video recording.',
  empty_file: 'That file is empty.',
  too_large: 'Documents can be at most 100 MB each and recordings at most 2 GB.',
  duplicate_media: 'This exact recording is already in the knowledge base.',
  storage_failed: 'The server could not store the recording. Try again.',
  too_large_for_memory:
    'This file is too large for the server to read right now. Try again when fewer files are being processed, or split it.',
  'too-many-files': 'A workspace can hold at most 20 files per save.',
  'empty-workspace': 'Enter knowledge or attach a file.',
  'no-original': 'This item has no original file to remove.',
  'not-single-file': 'Only a single-file item can have its file replaced.',
  locked: 'Unhide this item before editing it.',
  'expected-required': 'Choose at least one document that should answer an answerable question.',
  'expected-not-allowed': 'A question nothing answers cannot list expected documents.',
  'unknown-document': 'One of the chosen documents no longer exists.',
  question: 'Write the question in 3 to 500 characters.',
  'question-limit': 'You can keep at most 500 test questions.',
  'nothing-to-import': 'The file contains no questions.',
  'no-questions': 'Add test questions first.',
  'run-in-progress': 'An evaluation is already running. Wait for it to finish.',
  'min-score': 'Use a minimum score between 0 and 100.',
  'provider-unavailable': 'This plugin cannot connect.',
  'provider-not-configured':
    'This plugin is not set up on this server. Ask the workspace operator to add its OAuth application settings.',
  'choose-group': 'Choose the knowledge group for this plugin and save, then sync.',
  'choose-sources':
    'Add at least one source (see the hint in the configuration) and save, then sync.',
  'not-connected': 'Connect the account first.',
  'sync-running': 'A sync is already running.',
  'invalid-state': 'The sign-in expired or was already used. Start the connection again.',
  'exchange-failed': 'The provider did not accept the sign-in. Start the connection again.',
  'access-denied': 'Access was not granted.',
};

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;

  constructor(code: ServiceErrorCode, message = messages[code]) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
  }
}

/** A validation error worded as the server words the same reason code, for checks the client makes first. */
export function validationError(reason: string): ServiceError {
  return new ServiceError('validation', reasonMessages[reason]);
}

export function normalizeServiceError(error: unknown): ServiceError {
  if (error instanceof ServiceError) return error;
  if (error instanceof DOMException && error.name === 'AbortError') {
    return new ServiceError('cancelled');
  }
  if (isHttpFailure(error)) {
    if (error.code === 'ERR_CANCELED') return new ServiceError('cancelled');
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      return new ServiceError('timeout');
    }
    const status = error.response?.status;
    if (status === 401) {
      // Sign-in responses carry the remaining attempts; ordinary expired sessions carry nothing.
      const body = error.response?.data as { code?: unknown; attemptsLeft?: unknown } | undefined;
      if (body?.code === 'locked') {
        return new ServiceError(
          'unauthenticated',
          'This account is locked after too many failed attempts. Ask an administrator to unlock it (an administrator account unlocks itself after 15 minutes).',
        );
      }
      const left = body?.attemptsLeft;
      if (typeof left === 'number' && Number.isInteger(left) && left >= 0 && left <= 10) {
        const what = (body as { proof?: unknown } | undefined)?.proof;
        const wrong =
          what === 'code'
            ? 'Incorrect code.'
            : what === 'backup-code'
              ? 'Incorrect backup code.'
              : what === 'passkey'
                ? 'That passkey could not be verified.'
                : 'Incorrect email or password.';
        return new ServiceError(
          'unauthenticated',
          wrong +
            ' ' +
            left +
            (left === 1 ? ' attempt' : ' attempts') +
            ' left before this account is locked.',
        );
      }
      return new ServiceError('unauthenticated');
    }
    if (status === 403) {
      const reason = (error.response?.data as { reason?: unknown } | undefined)?.reason;
      if ((error.response?.data as { code?: unknown } | undefined)?.code === 'step-up-required')
        return new ServiceError(
          'forbidden',
          'Confirm your password to do this. Nothing was changed.',
        );
      if (reason === 'second-factor-required')
        return new ServiceError(
          'forbidden',
          'Set up an authenticator app or SMS number first. Until then only the security settings are available.',
        );
      if (reason === 'recovery-mode')
        return new ServiceError(
          'forbidden',
          'You are in recovery mode. Update your sign-in methods, then sign out and sign in normally.',
        );
      return new ServiceError('forbidden');
    }
    if (status === 404) return new ServiceError('not-found');
    // Only this one body code is surfaced; server bodies are otherwise never exposed.
    if (
      status === 400 &&
      (error.response?.data as { code?: unknown } | undefined)?.code === 'credential-required'
    ) {
      return new ServiceError('credential-required');
    }
    if (status === 400) {
      const reason = (error.response?.data as { reason?: unknown } | undefined)?.reason;
      const message = typeof reason === 'string' ? reasonMessages[reason] : undefined;
      if (message) return new ServiceError('validation', message);
    }
    if (status === 400 || status === 422) return new ServiceError('validation');
    // The answer route names why the AI provider failed (rejected model id, key, credit, limit); show that, not a generic line.
    const providerCode = (error.response?.data as { code?: unknown } | undefined)?.code;
    if (
      status === 503 &&
      typeof providerCode === 'string' &&
      providerCode.startsWith('provider-') &&
      providerCode in messages
    ) {
      const detail = (error.response?.data as { detail?: unknown } | undefined)?.detail;
      const said =
        typeof detail === 'string' && detail.trim()
          ? ' The provider said: ' + detail.trim().slice(0, 300)
          : '';
      return new ServiceError(
        providerCode as ServiceErrorCode,
        messages[providerCode as ServiceErrorCode] + said,
      );
    }
    // A proxy that cannot reach the backend answers with an empty or plain-text body, never the backend's JSON.
    if (status === 500) {
      const body = error.response?.data;
      if (body === undefined || body === null || body === '')
        return new ServiceError(
          'network',
          'The server is not reachable. Check that the backend is running, then try again.',
        );
    }
    // A group's monthly AI spending limit: name the group (an administrator's label, shown as plain text).
    if (status === 429 && providerCode === 'group-budget-reached') {
      const group = (error.response?.data as { group?: unknown } | undefined)?.group;
      return new ServiceError(
        'group-budget-reached',
        typeof group === 'string' && group.trim()
          ? `The group “${group.trim().slice(0, 120)}” has used its AI spending limit for this month. Ask an administrator to raise it, or wait until next month.`
          : messages['group-budget-reached'],
      );
    }
    if (status === 429 || status === 502 || status === 503 || status === 504) {
      return new ServiceError('unavailable');
    }
    if (status !== undefined && status >= 500) return new ServiceError('server');
    if (error.code === 'ERR_NETWORK') return new ServiceError('network');
  }
  // Do not expose server bodies, Axios configuration, credentials, or unknown exception text.
  return new ServiceError('unexpected');
}
