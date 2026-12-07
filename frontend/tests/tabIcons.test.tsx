import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { IconSetContext } from '../src/components/ui/iconSet';
import { phosphorIcons } from '../src/components/ui/phosphorIcons';
import { tabIcon } from '../src/components/ui/tabIcons';

/** The drawn icon for each tab name, in the Fluent set or the Phosphor set. */
function drawn(labels: readonly string[], phosphor: boolean): string[] {
  return labels.map((label) => {
    const { container, unmount } = render(
      <IconSetContext.Provider value={phosphor ? phosphorIcons : null}>
        {tabIcon(label)}
      </IconSetContext.Provider>,
    );
    const svg = container.querySelector('svg')?.innerHTML ?? '';
    unmount();
    return svg;
  });
}

const fallback = (phosphor: boolean) => drawn(['Something else'], phosphor)[0];

describe('tab icons', () => {
  const knowledge = [
    'Knowledge',
    'Index & search',
    'Duplicates',
    'Privacy',
    'Sensitivity',
    'Models',
  ];
  const plugins = ['Plugins', 'Channels', 'Connectors', 'Developers'];

  for (const phosphor of [false, true]) {
    const set = phosphor ? 'Phosphor' : 'Fluent';
    it(`gives each Company knowledge tab its own icon in the ${set} set`, () => {
      const icons = drawn(knowledge, phosphor);
      expect(new Set(icons).size).toBe(knowledge.length);
      expect(icons).not.toContain(fallback(phosphor));
    });

    it(`gives each Plugins tab its own icon in the ${set} set`, () => {
      const icons = drawn(plugins, phosphor);
      expect(new Set(icons).size).toBe(plugins.length);
      expect(icons).not.toContain(fallback(phosphor));
    });
  }
});
