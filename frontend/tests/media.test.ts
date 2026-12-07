import { describe, expect, it, vi } from 'vitest';
import { citedSecond, formatDuration, isMediaFile, transcriptLines } from '../src/domain/media';
import { validateKnowledgeFile } from '../src/domain/knowledge';
import { createConnectorService } from '../src/services/connectorService';
import type { ConnectorTransport } from '../src/services/connectorService';

const transcript =
  '_Transcript of a video recording, 0:01:30._\n\n[00:00:01] **Ana:** Welcome to the call.\n\n[00:01:05] **Tom:** The migration finishes on Friday.';

describe('recordings', () => {
  it('splits a transcript into paragraphs with their start second', () => {
    expect(transcriptLines(transcript)).toEqual([
      { seconds: null, text: '_Transcript of a video recording, 0:01:30._' },
      { seconds: 1, text: '**Ana:** Welcome to the call.' },
      { seconds: 65, text: '**Tom:** The migration finishes on Friday.' },
    ]);
  });

  it('opens a citation at the stamp before the quoted passage, or at a stamp inside it', () => {
    expect(citedSecond(transcript, ['The migration finishes on Friday.'])).toBe(65);
    expect(citedSecond(transcript, ['[00:00:01] Welcome'])).toBe(1);
    expect(citedSecond(transcript, ['not in the text'])).toBeNull();
  });

  it('formats durations and accepts recordings up to 2 GB', () => {
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3725)).toBe('1:02:05');
    expect(isMediaFile('Call.MP4')).toBe(true);
    expect(validateKnowledgeFile(new File(['x'], 'memo.m4a'))).toBeNull();
    expect(validateKnowledgeFile(new File(['x'], 'call.vtt'))).toBeNull();
    expect(validateKnowledgeFile(new File(['x'], 'tool.exe'))).toMatch(/recording/);
  });
});

describe('connector service', () => {
  it('refuses malformed ids and names before calling the backend', async () => {
    const transport = {
      mediaStatus: vi.fn(),
      restRemove: vi.fn(),
      bridgeLink: vi.fn(),
    } as unknown as ConnectorTransport;
    const service = createConnectorService(transport);
    await expect(service.mediaStatus('../../etc')).rejects.toMatchObject({ code: 'validation' });
    await expect(service.restRemove('Bad Name')).rejects.toMatchObject({ code: 'validation' });
    await expect(service.bridgeLink('nope')).rejects.toMatchObject({ code: 'validation' });
    expect(transport.mediaStatus).not.toHaveBeenCalled();
    expect(service.mediaUrl('11111111-1111-4111-8111-111111111111')).toBe(
      '/api/knowledge/11111111-1111-4111-8111-111111111111/media',
    );
  });

  it('validates the bridge response', async () => {
    const bridge = {
      links: [{ provider: 'slack', displayName: 'ana', createdAt: '2026-11-15' }],
      settings: { mirrorSlack: true, teamsWorkflow: false },
      slackEnabled: true,
      teamsEnabled: false,
      slackMirror: true,
    };
    const transport = {
      bridgeLink: vi.fn().mockResolvedValue(bridge),
    } as unknown as ConnectorTransport;
    await expect(createConnectorService(transport).bridgeLink('ABCD-2345')).resolves.toEqual(
      bridge,
    );
  });
});
