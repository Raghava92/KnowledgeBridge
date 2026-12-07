import { describe, expect, it } from 'vitest';
import { fillParts, partsToFill, pluginPresets } from '../src/domain/pluginPresets';

const preset = (id: string) => {
  const found = pluginPresets.find((entry) => entry.id === id);
  if (!found) throw new Error('Missing preset ' + id);
  return found;
};

describe('Hugging Face and Kaggle presets', () => {
  it('reads Hugging Face and Kaggle datasets on the topic the person types, newest first', () => {
    for (const id of ['huggingface-datasets', 'kaggle-datasets']) {
      const listUrl = preset(id).api?.listUrl ?? '';
      const parts = partsToFill([listUrl]);
      expect(parts).toEqual([expect.objectContaining({ token: 'YOUR-TOPIC', label: 'Topic' })]);
      expect(fillParts(listUrl, parts, { 'YOUR-TOPIC': 'finance' })).toContain('search=finance');
    }
    expect(preset('huggingface-datasets').api).toMatchObject({
      itemsPointer: '',
      idField: 'id',
      textField: 'description',
    });
    expect(preset('kaggle-datasets').api).toMatchObject({
      idField: 'ref',
      textField: 'subtitle',
      versionField: 'lastUpdated',
    });
  });

  it('reads Hugging Face daily papers by JSON Pointer and offers the Hub as MCP tools', () => {
    expect(preset('huggingface-papers').api).toMatchObject({
      titleField: '/paper/title',
      textField: '/paper/summary',
    });
    expect(partsToFill([preset('huggingface-papers').api?.listUrl ?? ''])).toEqual([]);
    expect(preset('huggingface-mcp')).toMatchObject({
      active: 'mcp',
      auth: 'bearer',
      mcp: { url: 'https://huggingface.co/mcp' },
    });
  });

  it('keeps every address on https', () => {
    for (const entry of pluginPresets) {
      for (const url of [entry.api?.listUrl, entry.mcp?.url].filter(Boolean))
        expect(url).toMatch(/^https:\/\//);
    }
  });
});
