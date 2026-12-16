import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from './Button';

describe('Button tone', () => {
  it('keeps the ink colour by default', () => {
    render(<Button variant="ghost">Go</Button>);
    expect(screen.getByRole('button', { name: 'Go' })).toHaveClass('text-fg');
  });

  it('lets a ghost button take the accent colour without the ink fighting it', () => {
    render(
      <Button variant="ghost" tone="accent">
        Go
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button).toHaveClass('text-accent');
    expect(button).not.toHaveClass('text-fg');
  });

  it('gives secondary buttons the muted and danger tones too', () => {
    render(
      <>
        <Button variant="secondary" tone="muted">
          Muted
        </Button>
        <Button variant="secondary" tone="danger">
          Danger
        </Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Muted' })).toHaveClass('text-fg-muted');
    expect(screen.getByRole('button', { name: 'Muted' })).not.toHaveClass('text-fg');
    expect(screen.getByRole('button', { name: 'Danger' })).toHaveClass('text-wrong');
  });

  it('keeps primary on the accent pair whatever the tone', () => {
    render(<Button tone="danger">Go</Button>);
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button).toHaveClass('text-accent-fill-fg');
    expect(button).not.toHaveClass('text-wrong');
  });
});

describe('Button flush', () => {
  it('pulls a flush button back to the content edge', () => {
    render(
      <Button variant="ghost" flush>
        Go
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button).toHaveClass('-ms-3', 'px-3');
    expect(button).not.toHaveClass('px-5');
  });

  it('keeps the usual padding otherwise', () => {
    render(<Button variant="ghost">Go</Button>);
    expect(screen.getByRole('button', { name: 'Go' })).toHaveClass('px-5');
  });
});
