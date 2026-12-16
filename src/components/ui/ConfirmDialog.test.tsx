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
});
