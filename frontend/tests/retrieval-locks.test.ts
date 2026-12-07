import { expect, it } from 'vitest';
import { createDemoServices } from '../src/mocks/services';

it('keeps retrieval locks out of Search, AI and entities, preserves admin editing and denies USER mutation/read', async () => {
  const services = createDemoServices();
  await services.session.signIn({
    email: 'admin@knowledgebridge.example',
    password: 'knowledgebridge',
  });
  const setLocked = services.knowledge.setLocked;
  if (!setLocked) throw new Error('Demo requires retrieval lock support.');
  await setLocked('onboarding', true);
  expect((await services.knowledge.get('onboarding')).hidden).toBe(true);
  for (const mode of ['search', 'synthesis'] as const)
    expect(
      (
        await services.knowledge.query({ question: 'Who coordinates onboarding?', mode })
      ).sources.map((source) => source.id),
    ).not.toContain('onboarding');
  expect(await services.entities.forSource('onboarding')).toEqual([]);
  if (!services.files?.updateMetadata) throw new Error('Demo requires file metadata support.');
  expect(
    (await services.files.updateMetadata('onboarding', { title: 'Onboarding handbook' })).hidden,
  ).toBe(true);
  await services.session.signOut();
  await services.session.signIn({
    email: 'user@knowledgebridge.example',
    password: 'knowledgebridge',
  });
  await expect(services.knowledge.get('onboarding')).rejects.toMatchObject({ code: 'not-found' });
  await expect(setLocked('onboarding', false)).rejects.toMatchObject({ code: 'forbidden' });
  await expect(services.files.read('onboarding', 'open')).rejects.toMatchObject({
    code: 'not-found',
  });
  await services.session.signOut();
  await services.session.signIn({
    email: 'admin@knowledgebridge.example',
    password: 'knowledgebridge',
  });
  await setLocked('onboarding', false);
  expect(
    (
      await services.knowledge.query({ question: 'Who coordinates onboarding?', mode: 'search' })
    ).sources.map((source) => source.id),
  ).toContain('onboarding');
}, 15_000);
