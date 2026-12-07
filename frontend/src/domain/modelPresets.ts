/**
 * Ready-made starting points for Add model. A preset chooses the provider, hosting, connection format and whether a key is
 * needed; the display name, model ID and service base URL stay empty for the administrator to enter from the provider.
 * A company's own provider is one more entry here (any OpenAI-compatible API needs no code).
 */
export type ModelPreset = {
  id: string;
  name: string;
  description: string;
  /** The provider value the backend stores ("other" for any OpenAI-compatible API without its own entry). */
  provider: 'openrouter' | 'huggingface' | 'ollama' | 'openai' | 'anthropic' | 'gemini' | 'other';
  hosting: 'api' | 'local';
  protocol: 'openai-compatible' | 'anthropic' | 'gemini';
  /** The provider's usual address; it identifies the provider's badge in the gallery and is not filled into the form. */
  endpoint: string;
  /** Where to create the key; absent for a model on this computer, which needs none. */
  key?: { label: string; url: string };
};

/** The presets in the order Add model lists them, after "New model". */
export const modelPresets: readonly ModelPreset[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    description: 'GPT models from OpenAI.',
    provider: 'openai',
    hosting: 'api',
    protocol: 'openai-compatible',
    endpoint: 'https://api.openai.com/v1',
    key: { label: 'OpenAI API key', url: 'https://platform.openai.com/api-keys' },
  },
  {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    description: 'Claude models from Anthropic.',
    provider: 'anthropic',
    hosting: 'api',
    protocol: 'anthropic',
    endpoint: 'https://api.anthropic.com',
    key: { label: 'Anthropic API key', url: 'https://console.anthropic.com/settings/keys' },
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    description: 'Gemini models from Google AI Studio.',
    provider: 'gemini',
    hosting: 'api',
    protocol: 'gemini',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
    key: { label: 'Gemini API key', url: 'https://aistudio.google.com/apikey' },
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    description: 'Hundreds of models from many providers with one key.',
    provider: 'openrouter',
    hosting: 'api',
    protocol: 'openai-compatible',
    endpoint: 'https://openrouter.ai/api/v1',
    key: { label: 'OpenRouter API key', url: 'https://openrouter.ai/keys' },
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    description: 'Open models through Hugging Face Inference Providers.',
    provider: 'huggingface',
    hosting: 'api',
    protocol: 'openai-compatible',
    endpoint: 'https://router.huggingface.co/v1',
    key: { label: 'Hugging Face access token', url: 'https://huggingface.co/settings/tokens' },
  },
  {
    id: 'ollama',
    name: 'Ollama',
    description: 'A model running in Ollama beside the server. No key needed.',
    provider: 'ollama',
    hosting: 'local',
    protocol: 'openai-compatible',
    endpoint: 'http://127.0.0.1:11434/v1',
  },
  {
    id: 'local-server',
    name: 'Local server (LM Studio, vLLM)',
    description: 'Any OpenAI-compatible model server you run yourself.',
    provider: 'other',
    hosting: 'local',
    protocol: 'openai-compatible',
    endpoint: 'http://127.0.0.1:1234/v1',
  },
];
