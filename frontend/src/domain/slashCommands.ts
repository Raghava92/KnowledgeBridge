export const slashCommands = [
  { id: 'theme', label: 'Theme', description: 'Change the current palette.' },
  { id: 'fonts', label: 'Fonts', description: 'Choose a named local font.' },
  { id: 'fonttype', label: 'Font type', description: 'Sans serif, serif or monospace.' },
  { id: 'fontsize', label: 'Font size', description: 'Set a positive pixel size.' },
  {
    id: 'iconsize',
    label: 'Icon size',
    description: 'Set interface icons to 16–28 px; default 21 px.',
  },
  { id: 'weight', label: 'Font weight', description: 'Light, normal or medium text.' },
  { id: 'textspacing', label: 'Text spacing', description: 'Line height and letter spacing.' },
  {
    id: 'elementspacing',
    label: 'Element spacing',
    description: 'Adjust layout gaps and padding.',
  },
  { id: 'mode', label: 'Mode', description: 'Switch between AI and Search.' },
  { id: 'models', label: 'Models', description: 'Choose an approved AI model.' },
  { id: 'shortcuts', label: 'Shortcuts', description: 'Configure sending and keyboard controls.' },
  { id: 'tone', label: 'Tone', description: 'Choose a response style for this chat.' },
  {
    id: 'usage',
    label: 'Analytics',
    description: 'Open your usage analytics or administrator workspace insights.',
  },
  {
    id: 'rem',
    label: 'Remind me',
    description: 'Set a reminder: /rem "task" 30 sec, 5 min or 1 hr. Tag @chat or @note.',
  },
  { id: 'help', label: 'Help', description: 'Open Guide.' },
] as const;
export type SlashCommand = (typeof slashCommands)[number]['id'];
export function matchingCommands(question: string) {
  const match = /^\/([a-z]*)$/i.exec(question);
  return match
    ? slashCommands.filter((command) => command.id.startsWith((match[1] ?? '').toLowerCase()))
    : [];
}
