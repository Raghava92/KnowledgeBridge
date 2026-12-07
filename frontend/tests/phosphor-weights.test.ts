import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  keepWeights,
  PHOSPHOR_DUOTONE,
  PHOSPHOR_WEIGHTS,
  weightsFor,
} from '../vite-phosphor-weights';

const defs = join(process.cwd(), 'node_modules/@phosphor-icons/react/dist/defs');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('Phosphor weights kept in the build', () => {
  it('keeps exactly the requested weights of a real icon file', () => {
    const code = readFileSync(join(defs, 'ArrowDown.es.js'), 'utf8');
    const out = keepWeights(code, ['regular', 'fill'], 'ArrowDown');
    const kept = [...out.matchAll(/\n {4}"(\w+)",\n/g)].map((match) => match[1]);
    expect(kept).toEqual(['fill', 'regular']);
    expect(out.length).toBeLessThan(code.length / 2);
    expect(out).toContain('export {');
  });

  it('keeps a drawing that spans several lines (ChatCircleText duotone)', () => {
    const code = readFileSync(join(defs, 'ChatCircleText.es.js'), 'utf8');
    const out = keepWeights(code, ['regular', 'duotone'], 'ChatCircleText');
    expect([...out.matchAll(/\n {4}"(\w+)",\n/g)].map((match) => match[1])).toEqual(['duotone', 'regular']);
    expect(out).toContain('opacity: "0.2"');
  });

  it('reads all six weights of every icon file in the installed package', () => {
    const all = ['bold', 'duotone', 'fill', 'light', 'regular', 'thin'];
    const files = readdirSync(defs).filter((name) => name.endsWith('.es.js'));
    expect(files.length).toBeGreaterThan(1000);
    for (const name of files) {
      const code = readFileSync(join(defs, name), 'utf8');
      expect(keepWeights(code, all, name), name).toBe(code.replace(/\r\n/g, '\n'));
    }
  });

  it('fails loudly when the package layout changes or regular would be lost', () => {
    expect(() => keepWeights('export default new Map();', ['regular'])).toThrow(/unexpected Phosphor layout/);
    const code = readFileSync(join(defs, 'ArrowDown.es.js'), 'utf8');
    expect(() => keepWeights(code, ['fill'])).toThrow(/regular weight is missing/);
  });

  it('covers every weight and duotone icon the app draws', () => {
    const files = sourceFiles(join(process.cwd(), 'src'));
    const allowed = new Set<string>([...PHOSPHOR_WEIGHTS, 'duotone']);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const match of text.matchAll(/weight=\{?\s*["']?(\w+)["']?/g)) {
        if (match[1] === 'useFill') continue; // appIcons: `useFill ? 'fill' : 'regular'`
        expect(allowed, `${file} uses weight ${match[1]}`).toContain(match[1]);
      }
      if (!text.includes("'duotone'") && !text.includes('"duotone"')) continue;
      for (const match of text.matchAll(/@phosphor-icons\/react\/dist\/csr\/(\w+)/g)) {
        expect(weightsFor(match[1] ?? ''), `${file}: add ${match[1]} to PHOSPHOR_DUOTONE`).toContain('duotone');
      }
    }
    expect(PHOSPHOR_DUOTONE.length).toBeGreaterThan(0);
  });
});
