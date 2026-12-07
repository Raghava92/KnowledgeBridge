import type { Plugin } from 'vite';

/**
 * Every Phosphor icon ships six drawings (thin, light, regular, bold, fill, duotone) and the bundler cannot tell which
 * ones are used, because the weight is picked at run time. The build keeps these drawings for every icon. To use another
 * weight (for example `weight="bold"`), add it here, or the icon renders empty; tests/phosphor-weights.test.ts fails
 * when the source uses a weight or a duotone icon that is not listed.
 */
export const PHOSPHOR_WEIGHTS = ['regular', 'fill'] as const;

/** Icons that are also drawn in duotone (the home page). Names are the file names under dist/csr. */
export const PHOSPHOR_DUOTONE = [
  'ArrowUpRight',
  'BookOpenText',
  'ChatCircleText',
  'FilePdf',
  'FileText',
  'GithubLogo',
  'Key',
  'Lightning',
  'LockKey',
  'MagnifyingGlass',
  'PresentationChart',
  'SealCheck',
  'ShieldCheck',
  'Sparkle',
  'UsersThree',
  'Video',
  'Wrench',
] as const;

const DEFS = /[\\/]@phosphor-icons[\\/]react[\\/]dist[\\/]defs[\\/]([^\\/]+)\.es\.js$/;
// One weight in a definition file: `  [\n    "bold",\n    <JSX, one or more lines indented further>\n  ]`.
const ENTRY = /^ {2}\[\n {4}"(\w+)",\n[\s\S]*?\n {2}\]/gm;
const OPENING = /^ {2}\[$/gm;
const MAP = /new Map\(\[\n[\s\S]*\n\]\)/;

/** Keeps only the listed weights in one Phosphor definition file; fails loudly if the package changed shape. */
export function keepWeights(code: string, weights: readonly string[], id = 'phosphor definition'): string {
  const entries = [...code.matchAll(ENTRY)];
  const openings = code.match(OPENING)?.length ?? 0;
  if (entries.length === 0 || entries.length !== openings || !MAP.test(code)) {
    throw new Error(`${id}: unexpected Phosphor layout; update vite-phosphor-weights.ts`);
  }
  const kept = entries.filter((entry) => weights.includes(entry[1] ?? ''));
  if (!kept.some((entry) => entry[1] === 'regular')) {
    throw new Error(`${id}: the regular weight is missing`);
  }
  const body = kept.map((entry) => entry[0]).join(',\n');
  return code.replace(MAP, () => `new Map([\n${body}\n])`);
}

/** The weights one icon keeps: the common ones, plus duotone for the listed icons. */
export function weightsFor(icon: string): readonly string[] {
  return (PHOSPHOR_DUOTONE as readonly string[]).includes(icon)
    ? [...PHOSPHOR_WEIGHTS, 'duotone']
    : PHOSPHOR_WEIGHTS;
}

/** Vite plugin: applies {@link keepWeights} to every Phosphor definition file in a production build. */
export function phosphorWeights(): Plugin {
  return {
    name: 'kb-phosphor-weights',
    apply: 'build',
    transform(code, id) {
      const icon = DEFS.exec(id)?.[1];
      if (!icon) return null;
      return { code: keepWeights(code, weightsFor(icon), id), map: null };
    },
  };
}
