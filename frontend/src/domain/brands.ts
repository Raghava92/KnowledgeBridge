/**
 * Automatic icons for AI models and plugins, worked out from what is already known about them (their name, provider,
 * model identifier and endpoint) with no network request: a known brand gets its colour and monogram; anything else
 * gets a calm colour picked from its name and its initials. Administrators can replace this with a built-in symbol or a
 * small uploaded image (see {@link parseIcon}).
 */
export interface BrandMark {
  label: string;
  mark: string;
  color: string;
  ink: string;
}

const brands: ReadonlyArray<{
  words: RegExp;
  label: string;
  mark: string;
  color: string;
  ink?: string;
}> = [
  { words: /\b(anthropic|claude)\b/, label: 'Anthropic', mark: 'C', color: '#D97757' },
  { words: /\b(openai|chatgpt|gpt)\b/, label: 'OpenAI', mark: 'AI', color: '#10A37F' },
  {
    words: /\b(gemini|gemma|google|generativelanguage)\b/,
    label: 'Google',
    mark: 'G',
    color: '#4285F4',
  },
  { words: /\bopenrouter\b/, label: 'OpenRouter', mark: 'OR', color: '#6467F2' },
  {
    words: /\b(hugging ?face|hf)\b/,
    label: 'Hugging Face',
    mark: 'HF',
    color: '#FFB000',
    ink: '#1F1F1F',
  },
  { words: /\bollama\b/, label: 'Ollama', mark: 'Ol', color: '#3A3A3A' },
  { words: /\bdeepseek\b/, label: 'DeepSeek', mark: 'DS', color: '#4D6BFE' },
  {
    words: /\b(mistral|mixtral|codestral|ministral)\b/,
    label: 'Mistral',
    mark: 'M',
    color: '#FA520F',
  },
  { words: /\b(meta|llama)\b/, label: 'Meta Llama', mark: 'L', color: '#0866FF' },
  { words: /\b(qwen|alibaba|qwq)\b/, label: 'Qwen', mark: 'Q', color: '#615CED' },
  { words: /\b(xai|x ai|grok)\b/, label: 'xAI', mark: 'X', color: '#2B2B2B' },
  { words: /\b(cohere|command r)\b/, label: 'Cohere', mark: 'Co', color: '#39594D' },
  { words: /\b(phi|azure|microsoft)\b/, label: 'Microsoft', mark: 'Ms', color: '#0078D4' },
  { words: /\b(nvidia|nemotron)\b/, label: 'NVIDIA', mark: 'N', color: '#76B900', ink: '#1F1F1F' },
  { words: /\b(glm|zhipu|z ai)\b/, label: 'Zhipu GLM', mark: 'Z', color: '#3859FF' },
  { words: /\b(kimi|moonshot)\b/, label: 'Moonshot', mark: 'K', color: '#1E2633' },
  { words: /\bgroq\b/, label: 'Groq', mark: 'Gq', color: '#F55036' },
  { words: /\b(perplexity|sonar)\b/, label: 'Perplexity', mark: 'P', color: '#20808D' },
  { words: /\bslack\b/, label: 'Slack', mark: 'S', color: '#4A154B' },
  { words: /\bgithub\b/, label: 'GitHub', mark: 'GH', color: '#24292F' },
  { words: /\bconfluence\b/, label: 'Confluence', mark: 'C', color: '#1868DB' },
  { words: /\bdrive\b/, label: 'Google Drive', mark: 'D', color: '#1FA463' },
  { words: /\bgmail\b/, label: 'Gmail', mark: 'M', color: '#EA4335' },
  { words: /\boutlook\b/, label: 'Outlook', mark: 'O', color: '#0078D4' },
  { words: /\b(onedrive|sharepoint)\b/, label: 'OneDrive', mark: 'OD', color: '#0364B8' },
  { words: /\bjira\b/, label: 'Jira', mark: 'J', color: '#1868DB' },
  { words: /\bnotion\b/, label: 'Notion', mark: 'N', color: '#191919' },
  { words: /\bservicenow\b/, label: 'ServiceNow', mark: 'SN', color: '#293E40' },
  { words: /\bzendesk\b/, label: 'Zendesk', mark: 'Z', color: '#03363D' },
  { words: /\blinear\b/, label: 'Linear', mark: 'L', color: '#5E6AD2' },
  { words: /\basana\b/, label: 'Asana', mark: 'A', color: '#F06A6A' },
  { words: /\bteams\b/, label: 'Microsoft Teams', mark: 'T', color: '#5059C9' },
];

/** Colours for generated monograms. They are not logos, so white text on each must reach WCAG AA 4.5:1 (tested). */
export const calm = [
  '#5666F0',
  '#0E8183',
  '#B05398',
  '#A3680C',
  '#3C7D4E',
  '#7056C9',
  '#B4493F',
  '#2F6FB0',
];

/** Two letters for a name with several words, one for a single word, "?" for nothing usable. */
function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return '?';
  return (
    words.length > 1 ? words[0]!.charAt(0) + words[1]!.charAt(0) : words[0]!.slice(0, 1)
  ).toUpperCase();
}

/**
 * An address names its provider by its host. Its path says nothing about the brand: Gemini, Groq and many other servers
 * answer at ".../openai/v1" because they speak the OpenAI-compatible protocol.
 */
function hostOf(clue: string): string {
  const match = /^https?:\/\/([^/?#]+)/i.exec(clue);
  return match ? match[1]! : clue;
}

/** The brand that best fits these clues (a known brand in any clue first, else the name's own mark and colour). */
export function brandFor(
  name: string,
  ...clues: ReadonlyArray<string | null | undefined>
): BrandMark {
  // "llama3.1:8b" or "gpt-4o": the brand is split from its version so the word matches on its own.
  const text = [name, ...clues.map((clue) => (clue ? hostOf(clue) : clue))]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .replace(/[/_.:-]+/g, ' ')
    .replace(/([a-z])(\d)/g, '$1 $2');
  const known = brands.find((brand) => brand.words.test(text));
  if (known)
    return {
      label: known.label,
      mark: known.mark,
      color: known.color,
      ink: known.ink ?? '#FFFFFF',
    };
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return { label: name, mark: initials(name), color: calm[hash % calm.length]!, ink: '#FFFFFF' };
}

/** What an icon value asks for: the automatic mark, one of the built-in symbols, or an uploaded image. */
export type IconChoice =
  { kind: 'auto' } | { kind: 'symbol'; name: string } | { kind: 'image'; src: string };

const IMAGE = /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/;

/** Reads a stored icon value; anything unrecognised falls back to the automatic mark. */
export function parseIcon(value: string | null | undefined): IconChoice {
  if (!value) return { kind: 'auto' };
  const symbol = /^icon:([a-z][a-z0-9-]{0,31})$/.exec(value);
  if (symbol) return { kind: 'symbol', name: symbol[1]! };
  return IMAGE.test(value) ? { kind: 'image', src: value } : { kind: 'auto' };
}

/** The largest image an administrator may upload as an icon (the server enforces the same limit). */
export const MAX_ICON_BYTES = 48 * 1024;
