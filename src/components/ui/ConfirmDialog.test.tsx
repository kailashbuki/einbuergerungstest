import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

function Harness({ onConfirm = () => {}, onCancel }: { onConfirm?: () => void; onCancel?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-testid="page">
      <button type="button" onClick={() => setOpen(true)}>
        End
      </button>
      {open ? (
        <ConfirmDialog
          label="End session"
          message="End this session? Your answers so far are saved."
          confirmLabel="End session"
          cancelLabel="Keep going"
          onConfirm={onConfirm}
          onCancel={() => {
            onCancel?.();
            setOpen(false);
          }}
          testId="dlg"
        />
      ) : null}
    </div>
  );
}

function openDialog(props: Parameters<typeof Harness>[0] = {}) {
  render(<Harness {...props} />);
  const opener = screen.getByRole('button', { name: 'End' });
  opener.focus();
  fireEvent.click(opener);
  return { opener, dialog: screen.getByRole('alertdialog', { name: 'End session' }) };
}

describe('ConfirmDialog', () => {
  it('renders into <body> over a blurred backdrop, outside the page that opened it', () => {
    const { dialog } = openDialog();
    expect(screen.getByTestId('page').contains(dialog)).toBe(false);
    expect(dialog.parentElement).toHaveClass('fixed', 'inset-0', 'backdrop-blur-sm');
    expect(dialog.parentElement!.parentElement).toBe(document.body);
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('End this session? Your answers so far are saved.');
  });

  it('is wide enough for two one-line buttons, and stacks them rather than wrap a label', () => {
    const { dialog } = openDialog();
    expect(dialog).toHaveClass('max-w-md');
    expect(dialog.parentElement).toHaveClass('p-4');
    const actions = screen.getByTestId('confirm-actions');
    expect(actions).toHaveClass('flex', 'flex-wrap');
    for (const button of actions.querySelectorAll('button')) {
      expect(button).toHaveClass('whitespace-nowrap', '!min-w-fit', 'flex-1');
    }
  });

  it('focuses the safe choice, and gives focus back on close', () => {
    const { opener } = openDialog();
    expect(screen.getByRole('button', { name: 'Keep going' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Keep going' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('cancels on Escape and on a tap on the backdrop, but not on a tap inside', () => {
    const onCancel = vi.fn();
    const { dialog } = openDialog({ onCancel });
    fireEvent.click(dialog);
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    fireEvent.click(screen.getByRole('alertdialog').parentElement!);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('confirms only from the confirm button', () => {
    const onConfirm = vi.fn();
    openDialog({ onConfirm });
    fireEvent.click(screen.getByRole('button', { name: 'End session' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('keeps Tab inside the dialog', () => {
    const { dialog } = openDialog();
    const keep = screen.getByRole('button', { name: 'Keep going' });
    const end = screen.getByRole('button', { name: 'End session' });
    end.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(keep).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(end).toHaveFocus();
  });

  it('dims the page with a dark scrim in either theme, not the text colour', () => {
    const { dialog } = openDialog();
    // `bg-fg/30` is a light veil in dark mode; the scrim must darken in both.
    expect(dialog.parentElement).toHaveClass('bg-black/40');
    expect(dialog.parentElement!.className).not.toMatch(/bg-fg\//);
  });

  it('makes the rest of the page inert while open, and only for as long as it is open', () => {
    // A sibling that was inert before the dialog must stay inert after it.
    const already = document.createElement('div');
    already.setAttribute('inert', '');
    document.body.appendChild(already);

    openDialog();
    const backdrop = screen.getByRole('alertdialog').parentElement!;
    const others = [...document.body.children].filter((el) => el !== backdrop);
    expect(others.length).toBeGreaterThan(0);
    for (const el of others) expect(el).toHaveAttribute('inert');
    expect(backdrop).not.toHaveAttribute('inert');

    fireEvent.click(screen.getByRole('button', { name: 'Keep going' }));
    for (const el of others.filter((el) => el !== already)) expect(el).not.toHaveAttribute('inert');
    expect(already).toHaveAttribute('inert');
    already.remove();
  });
});
