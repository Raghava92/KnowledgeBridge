import { memo } from 'react';
import type { ComponentType } from 'react';
import {
  Apps20Regular,
  BookOpen20Regular,
  Bot20Regular,
  BrainCircuit20Regular,
  CalendarLtr20Regular,
  Chat20Regular,
  Cloud20Regular,
  Code20Regular,
  Database20Regular,
  DocumentText20Regular,
  Flash20Regular,
  Flow20Regular,
  Folder20Regular,
  Globe20Regular,
  Image20Regular,
  Lightbulb20Regular,
  Mail20Regular,
  Mic20Regular,
  PeopleTeam20Regular,
  PlugConnected20Regular,
  Rocket20Regular,
  Search20Regular,
  Shield20Regular,
  Sparkle20Regular,
  Star20Regular,
  Video20Regular,
} from './appIcons';
import { brandFor, parseIcon } from '../../domain/brands';

type Glyph = ComponentType<{ 'aria-hidden'?: boolean | 'true' | 'false' }>;

/** The built-in symbols an administrator can pick for a model or plugin, by stored name. */
export const iconSymbols: Readonly<Record<string, { label: string; Icon: Glyph }>> = {
  sparkle: { label: 'Sparkle', Icon: Sparkle20Regular },
  brain: { label: 'Brain', Icon: BrainCircuit20Regular },
  bot: { label: 'Bot', Icon: Bot20Regular },
  chat: { label: 'Chat', Icon: Chat20Regular },
  code: { label: 'Code', Icon: Code20Regular },
  cloud: { label: 'Cloud', Icon: Cloud20Regular },
  database: { label: 'Database', Icon: Database20Regular },
  globe: { label: 'Web', Icon: Globe20Regular },
  mail: { label: 'Mail', Icon: Mail20Regular },
  people: { label: 'People', Icon: PeopleTeam20Regular },
  book: { label: 'Book', Icon: BookOpen20Regular },
  document: { label: 'Document', Icon: DocumentText20Regular },
  search: { label: 'Search', Icon: Search20Regular },
  flash: { label: 'Fast', Icon: Flash20Regular },
  shield: { label: 'Shield', Icon: Shield20Regular },
  rocket: { label: 'Rocket', Icon: Rocket20Regular },
  plug: { label: 'Plug', Icon: PlugConnected20Regular },
  apps: { label: 'Apps', Icon: Apps20Regular },
  calendar: { label: 'Calendar', Icon: CalendarLtr20Regular },
  folder: { label: 'Folder', Icon: Folder20Regular },
  image: { label: 'Image', Icon: Image20Regular },
  mic: { label: 'Voice', Icon: Mic20Regular },
  video: { label: 'Video', Icon: Video20Regular },
  flow: { label: 'Workflow', Icon: Flow20Regular },
  star: { label: 'Star', Icon: Star20Regular },
  idea: { label: 'Idea', Icon: Lightbulb20Regular },
};

/**
 * A model's or plugin's icon: the administrator's uploaded image or chosen symbol, else an automatic brand mark worked
 * out from its name and settings. Decorative (the name is always written beside it), so screen readers skip it.
 */
function ItemIconView({
  icon,
  name,
  clues = [],
  size = 'medium',
}: {
  icon?: string | null | undefined;
  name: string;
  clues?: ReadonlyArray<string | null | undefined>;
  size?: 'small' | 'medium' | 'large';
}) {
  const choice = parseIcon(icon);
  const className = 'item-icon item-icon--' + size;
  if (choice.kind === 'image') {
    return (
      <span className={className + ' item-icon--image'} aria-hidden="true">
        <img src={choice.src} alt="" />
      </span>
    );
  }
  const symbol = choice.kind === 'symbol' ? iconSymbols[choice.name] : undefined;
  if (symbol)
    return (
      <span className={className + ' item-icon--symbol'} aria-hidden="true">
        <symbol.Icon aria-hidden="true" />
      </span>
    );
  const brand = brandFor(name, ...clues);
  return (
    <span
      className={className + ' item-icon--brand'}
      aria-hidden="true"
      title={brand.label}
      style={{ background: brand.color, color: brand.ink }}
    >
      {brand.mark}
    </span>
  );
}

/** The icon only redraws when what it shows changes (the clue list is compared by value). */
export const ItemIcon = memo(
  ItemIconView,
  (a, b) =>
    a.icon === b.icon &&
    a.name === b.name &&
    a.size === b.size &&
    (a.clues ?? []).join('|') === (b.clues ?? []).join('|'),
);
