const providers: Record<string, string> = {
  openrouter: 'OpenRouter',
  huggingface: 'Hugging Face',
  ollama: 'Ollama',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Gemini',
  other: 'Other',
};

/** The model's own name and, in brackets, where it runs: "anthropic/claude-haiku-5.5 (OpenRouter)". Names are edited on the AI models page. */
export function modelLabel(model: {
  name: string;
  provider?: string | undefined;
  hosting?: 'local' | 'api' | undefined;
}): { name: string; provider: string; text: string } {
  const provider = model.provider
    ? (providers[model.provider] ?? model.provider)
    : model.hosting === 'local'
      ? 'Local'
      : model.hosting === 'api'
        ? 'API'
        : '';
  const prefix = provider ? provider + ': ' : '';
  const name =
    prefix && model.name.toLowerCase().startsWith(prefix.toLowerCase())
      ? model.name.slice(prefix.length)
      : model.name;
  return { name, provider, text: provider ? `${name} (${provider})` : name };
}
