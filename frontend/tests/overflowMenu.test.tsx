import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { z } from 'zod';
import { OverflowMenu } from '../src/components/ui/OverflowMenu';
import { FolderEntities } from '../src/features/entities/FolderEntities';
import type { knowledgeTagSchema } from '../src/domain/knowledge';

describe('More actions menu', () => {
  it('measures wrapped actions and flips the complete dock above a bottom-edge trigger', async () => {
    const height = vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(240);
    const width = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(320);
    const menuHeight = vi
      .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('action-hub') ? 120 : 36;
      });
    const menuWidth = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(300);
    const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 274,
      y: 180,
      top: 180,
      bottom: 216,
      left: 274,
      right: 310,
      width: 36,
      height: 36,
      toJSON: () => ({}),
    });
    try {
      render(<OverflowMenu items={[{ label: 'Disconnect my account', onSelect: vi.fn() }]} />);
      await userEvent.setup().click(screen.getByRole('button', { name: 'More actions' }));
      const menu = screen.getByRole('menu');
      expect(menu.style.top).toBe('54px');
      expect(menu.style.left).toBe('10px');
      expect(menu.style.maxHeight).toBe('224px');
      expect(menu.style.transformOrigin).toBe('bottom right');
      expect(within(menu).getByRole('menuitem', { name: 'Disconnect my account' })).toHaveFocus();
    } finally {
      height.mockRestore();
      width.mockRestore();
      menuHeight.mockRestore();
      menuWidth.mockRestore();
      bounds.mockRestore();
    }
  });
  it('shows a labelled button when given text, opens with the arrow key, and keeps Escape from reaching the page', async () => {
    const files = vi.fn();
    const pageEscape = vi.fn();
    render(
      <div
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.defaultPrevented) pageEscape();
        }}
      >
        <OverflowMenu
          text="Upload knowledge"
          label="Choose what to add"
          items={[
            { label: 'Files', onSelect: files },
            { label: 'Folder', onSelect: vi.fn() },
          ]}
        />
      </div>,
    );
    const user = userEvent.setup();
    const trigger = screen.getByRole('button', { name: 'Upload knowledge' });
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menu', { name: 'Choose what to add' })).toHaveAttribute(
      'aria-orientation',
      'vertical',
    );
    expect(screen.getByRole('menuitem', { name: 'Files' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(pageEscape).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    await user.click(screen.getByRole('menuitem', { name: 'Files' }));
    expect(files).toHaveBeenCalledOnce();
  });
  it('opens on the first item, moves with arrow keys, runs with Enter and closes with Escape', async () => {
    const details = vi.fn();
    const remove = vi.fn();
    render(
      <OverflowMenu
        label="Folder actions"
        items={[
          { label: 'Folder details', onSelect: details },
          { label: 'Delete folder', danger: true, onSelect: remove },
        ]}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Folder actions' }));
    expect(screen.getByRole('menuitem', { name: 'Folder details' })).toHaveFocus();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(remove).toHaveBeenCalledOnce();
    expect(details).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Folder actions' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'Folder actions' })).toHaveFocus();
  });
});

describe('Folder entities', () => {
  type Tag = z.infer<typeof knowledgeTagSchema>;
  function Harness({ onSave }: { onSave: (tags: Tag[]) => void }) {
    const [tags, setTags] = useState<Tag[]>([]);
    return (
      <FolderEntities
        tags={tags}
        onChange={(next) => {
          setTags(next);
          onSave(next);
        }}
      />
    );
  }

  it('offers the same fields as an item entity, one under another, and saves a person with every detail', async () => {
    const onSave = vi.fn();
    render(<Harness onSave={onSave} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add entity' }));
    for (const name of ['Name', 'Email', 'Phone', 'Teams', 'Projects', 'Other names']) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
    await user.type(screen.getByLabelText('Name'), 'Avery Chen');
    await user.type(screen.getByLabelText('Email'), 'avery@example.com');
    await user.type(screen.getByLabelText('Teams'), 'Support, Web');
    await user.type(screen.getByLabelText('Other names'), 'AC');
    await user.click(screen.getAllByRole('button', { name: 'Add entity' }).at(-1)!);
    expect(onSave).toHaveBeenLastCalledWith([
      {
        name: 'Avery Chen',
        kind: 'person',
        email: 'avery@example.com',
        teams: ['Support', 'Web'],
        aliases: ['AC'],
      },
    ]);
    expect(screen.getByText('Avery Chen')).toBeInTheDocument();
  });
});
