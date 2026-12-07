import type { Icon } from '@phosphor-icons/react';
import { ChatCircleTextIcon } from '@phosphor-icons/react/dist/csr/ChatCircleText';
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText';
import { KeyIcon } from '@phosphor-icons/react/dist/csr/Key';
import { LightningIcon } from '@phosphor-icons/react/dist/csr/Lightning';
import { LockKeyIcon } from '@phosphor-icons/react/dist/csr/LockKey';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { SealCheckIcon } from '@phosphor-icons/react/dist/csr/SealCheck';
import { ShieldCheckIcon } from '@phosphor-icons/react/dist/csr/ShieldCheck';
import { SparkleIcon } from '@phosphor-icons/react/dist/csr/Sparkle';
import { UsersThreeIcon } from '@phosphor-icons/react/dist/csr/UsersThree';

/** The meanings the landing page draws. */
export type HomeIconKind =
  'shield' | 'lock' | 'key' | 'search' | 'doc' | 'chat' | 'spark' | 'check' | 'bolt' | 'people';

/**
 * Landing-page icons: Phosphor duotone glyphs, the app's default icon set, drawn in the page's accent colour with no
 * coloured tile behind them, so they suit light, dark and blurred themes alike. The heading beside each icon says what it
 * means, so the icon itself is hidden from screen readers.
 */
const glyphs: Record<HomeIconKind, Icon> = {
  shield: ShieldCheckIcon,
  lock: LockKeyIcon,
  key: KeyIcon,
  search: MagnifyingGlassIcon,
  doc: FileTextIcon,
  chat: ChatCircleTextIcon,
  spark: SparkleIcon,
  check: SealCheckIcon,
  bolt: LightningIcon,
  people: UsersThreeIcon,
};

/** One decorative icon in a square of the given size. */
export function HomeIcon({ kind, size = 48 }: { kind: HomeIconKind; size?: number }) {
  const Glyph = glyphs[kind];
  return (
    <span
      className="home-icon"
      data-kind={kind}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <Glyph size={Math.round(size * 0.86)} weight="duotone" />
    </span>
  );
}
