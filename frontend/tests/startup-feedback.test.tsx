import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createDemoServices } from '../src/mocks/services';
import { Dialog } from '../src/components/ui/Dialog';

afterEach(() => vi.useRealTimers());

it('resolves local session and knowledge reads without synthetic network waits', async () => {
  vi.useFakeTimers();
  const services = createDemoServices();
  const session = vi.fn();
  const initial = services.session.getSession().then(session);
  await vi.advanceTimersByTimeAsync(0);
  expect(session).toHaveBeenCalledWith(null);
  await initial;
  const signedIn = services.session.signIn({
    email: 'admin@knowledgebridge.example',
    password: 'knowledgebridge',
  });
  await vi.advanceTimersByTimeAsync(0);
  await signedIn;
  const knowledge = vi.fn();
  const list = services.knowledge.list().then(knowledge);
  await vi.advanceTimersByTimeAsync(0);
  expect(knowledge).toHaveBeenCalledOnce();
  expect(knowledge.mock.calls[0]?.[0].length).toBeGreaterThan(0);
  await list;
});

it('still rejects aborted local session reads', async () => {
  vi.useFakeTimers();
  const services = createDemoServices();
  const controller = new AbortController();
  const read = services.session.getSession(controller.signal);
  const rejected = expect(read).rejects.toMatchObject({ code: 'cancelled' });
  controller.abort();
  await rejected;
});

it('native dialogs preserve busy dismissal guards and close on controlled state changes', () => {
  const close = vi.fn();
  const content = (open: boolean, busy: boolean) => (
    <Dialog open={open} busy={busy} title="Confirm" description="Review the change" onClose={close}>
      <button>Continue</button>
    </Dialog>
  );
  const view = render(content(true, true));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveAttribute('open');
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(close).not.toHaveBeenCalled();
  view.rerender(content(true, false));
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(close).toHaveBeenCalledOnce();
  view.rerender(content(false, false));
  expect(dialog).not.toHaveAttribute('open');
  view.rerender(content(true, false));
  view.unmount();
  expect(dialog).not.toHaveAttribute('open');
});
