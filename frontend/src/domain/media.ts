import { z } from 'zod';

/** Status of one recording as the backend reports it (GET /api/knowledge/{id}/media/status). */
export const mediaStatusSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['audio', 'video']),
  phase: z.enum(['queued', 'extracting', 'transcribing', 'transcribed', 'failed', 'cancelled']),
  progress: z.number().int().min(0).max(100),
  durationSeconds: z.number().int().nonnegative().nullable(),
  errorCode: z.string().nullable(),
  language: z.string().nullable(),
  engine: z.string().nullable(),
  sizeBytes: z.number().nonnegative(),
  playable: z.boolean(),
  /** Seconds the current run has been working (server clock); absent from older servers, null when not running. */
  elapsedSeconds: z.number().int().nonnegative().nullish(),
});
export type MediaStatus = z.infer<typeof mediaStatusSchema>;
export const mediaStatusMapSchema = z.record(z.string(), mediaStatusSchema);

export const mediaExtensions = [
  '.mp3',
  '.wav',
  '.m4a',
  '.aac',
  '.ogg',
  '.oga',
  '.opus',
  '.flac',
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.avi',
  '.m4v',
] as const;
export const transcriptExtensions = ['.vtt', '.srt'] as const;
export const maxMediaBytes = 2 * 1024 * 1024 * 1024;

export function isMediaFile(name: string): boolean {
  const lower = name.toLowerCase();
  return mediaExtensions.some((extension) => lower.endsWith(extension));
}

export function isMediaType(type: string): type is 'audio' | 'video' {
  return type === 'audio' || type === 'video';
}

/** Plain-language reasons for the stable error codes of the transcription pipeline. */
export const mediaErrorMessages: Record<string, string> = {
  engine_missing:
    'The transcription engine is not installed on the server (ffmpeg and faster-whisper).',
  unreadable_media:
    'The recording could not be read. It may be damaged or use an unsupported codec.',
  too_long: 'The recording is longer than the server accepts.',
  too_large: 'The recording is larger than the server accepts.',
  transcribe_timeout: 'Transcription took too long and was stopped.',
  no_speech: 'No speech was found in the recording.',
  cancelled: 'Transcription was cancelled.',
  duplicate_media: 'This exact recording is already in the knowledge base.',
  engine_failed: 'The transcription engine failed. Try again.',
  not_transcribed: 'The recording has no transcript yet.',
  internal_error: 'Transcription stopped unexpectedly.',
};

export const mediaPhaseLabels: Record<MediaStatus['phase'], string> = {
  queued: 'Queued',
  extracting: 'Preparing audio',
  transcribing: 'Transcribing',
  transcribed: 'Transcribed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const STAMP = /\[(\d{2}):(\d{2}):(\d{2})\]/g;

/** One transcript paragraph and the second it starts at; null when the line has no stamp. */
export type TranscriptLine = { seconds: number | null; text: string };

export function stampSeconds(hours: string, minutes: string, seconds: string): number {
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

/** Splits transcript Markdown into paragraphs with their start time, for a transcript view that seeks the player. */
export function transcriptLines(markdown: string): TranscriptLine[] {
  return markdown
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const match = /^\[(\d{2}):(\d{2}):(\d{2})\]\s*/.exec(block);
      return match
        ? {
            seconds: stampSeconds(match[1]!, match[2]!, match[3]!),
            text: block.slice(match[0].length),
          }
        : { seconds: null, text: block };
    });
}

/** The start second of the first cited passage: the last stamp before the quote, or a stamp inside it. */
export function citedSecond(markdown: string, quotes: string[]): number | null {
  for (const quote of quotes) {
    const inside = new RegExp(STAMP.source).exec(quote);
    if (inside) return stampSeconds(inside[1]!, inside[2]!, inside[3]!);
    const at = markdown.indexOf(quote.trim().slice(0, 80));
    if (at < 0) continue;
    let last: number | null = null;
    for (const match of markdown.slice(0, at).matchAll(STAMP))
      last = stampSeconds(match[1]!, match[2]!, match[3]!);
    if (last !== null) return last;
  }
  return null;
}

export function formatDuration(total: number | null): string {
  if (total === null) return '';
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = total % 60;
  return (
    (hours ? hours + ':' + String(minutes).padStart(2, '0') : String(minutes)) +
    ':' +
    String(seconds).padStart(2, '0')
  );
}

/** Connector framework (Priority B). */
export const connectorSchema = z.object({
  provider: z.string(),
  name: z.string(),
  auth: z.string(),
  scopes: z.array(z.string()),
  sourceForms: z.array(z.string()),
  content: z.array(z.string()),
  sync: z.string(),
  permissions: z.string(),
  limits: z.string(),
  docs: z.string(),
});
export type Connector = z.infer<typeof connectorSchema>;
export const connectorTestSchema = z.object({
  ok: z.boolean(),
  account: z.string().nullable().optional(),
  code: z.string().optional(),
});
export type ConnectorTest = z.infer<typeof connectorTestSchema>;

export const restConnectorSchema = z.object({
  name: z.string(),
  listUrl: z.string(),
  itemsPointer: z.string(),
  idField: z.string(),
  titleField: z.string(),
  textField: z.string(),
  versionField: z.string(),
  nextPointer: z.string(),
  authHeader: z.string(),
  hasSecret: z.boolean(),
});
export type RestConnector = z.infer<typeof restConnectorSchema>;
export type RestConnectorInput = Omit<RestConnector, 'hasSecret'> & { secret?: string | null };

export const mcpServerSchema = z.object({
  id: z.number(),
  name: z.string(),
  url: z.string(),
  groups: z.array(z.string()),
  allowedTools: z.array(z.string()),
  enabled: z.boolean(),
  hasSecret: z.boolean(),
  protocolVersion: z.string().nullable(),
  lastError: z.string().nullable(),
  lastCheckedAt: z.string().nullable(),
});
export type McpServer = z.infer<typeof mcpServerSchema>;
export type McpServerInput = {
  name: string;
  url: string;
  secret?: string | null;
  groups: string[];
  allowedTools: string[];
  enabled: boolean;
};

export const mcpToolSchema = z.object({
  server: z.string(),
  name: z.string(),
  description: z.string(),
  readOnly: z.boolean(),
  inputSchema: z.unknown(),
});
export type McpTool = z.infer<typeof mcpToolSchema>;

export const mcpApprovalSchema = z.object({
  id: z.string(),
  server: z.string(),
  tool: z.string(),
  arguments: z.unknown(),
  status: z.enum(['pending', 'approved', 'rejected', 'done', 'failed']),
  requestedBy: z.number(),
  result: z.unknown().nullable(),
  createdAt: z.string(),
});
export type McpApproval = z.infer<typeof mcpApprovalSchema>;

export const apiTokenSchema = z.object({
  id: z.number(),
  name: z.string(),
  prefix: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  lastUsedAt: z.string().nullable(),
});
export type ApiToken = z.infer<typeof apiTokenSchema>;
export const createdTokenSchema = z.object({
  token: apiTokenSchema,
  secret: z.string().startsWith('kbp_'),
});
export type CreatedToken = z.infer<typeof createdTokenSchema>;
/** Whether other apps can reach this server: the REST API, the MCP server, the call limit and the public address. */
export const developerStatusSchema = z.object({
  apiEnabled: z.boolean(),
  mcpEnabled: z.boolean(),
  perMinute: z.number().int().positive(),
  publicUrl: z.string().url(),
});
export type DeveloperStatus = z.infer<typeof developerStatusSchema>;
/** The owner of a personal access token, as GET /api/v1/me reports it. */
export const tokenOwnerSchema = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string(),
  role: z.string(),
});
export type TokenOwner = z.infer<typeof tokenOwnerSchema>;

/** Chat apps bridge: linked Slack and Teams accounts and where notifications are mirrored. */
export const bridgeSchema = z.object({
  links: z.array(
    z.object({
      provider: z.enum(['slack', 'teams']),
      displayName: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  settings: z.object({ mirrorSlack: z.boolean(), teamsWorkflow: z.boolean() }),
  slackEnabled: z.boolean(),
  teamsEnabled: z.boolean(),
  slackMirror: z.boolean(),
});
export type Bridge = z.infer<typeof bridgeSchema>;

/** Search quality settings (Knowledge > Index & search). */
export const retrievalSettingsSchema = z.object({
  sections: z.boolean(),
  rerank: z.boolean(),
  minScore: z.number().min(0).max(1),
  localRerank: z.boolean(),
});
export type RetrievalSettings = z.infer<typeof retrievalSettingsSchema>;
