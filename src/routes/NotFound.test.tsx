import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import NotFound from './NotFound';
import { Button } from '@/components/ui/Button';
import { LARGE_TITLE, PAGE_COLUMN } from '@/components/ui/Page';
import { I18nProvider } from '@/i18n/useT';

describe('the 404 page', () => {
  it('uses the shared page column and large title, with one filled way home', () => {
    render(
      <I18nProvider initialLocale="en">
        <MemoryRouter>
          <NotFound />
        </MemoryRouter>
      </I18nProvider>,
    );
    expect(screen.getByTestId('not-found').className).toContain(PAGE_COLUMN);
    expect(screen.getByRole('heading', { level: 1 }).className).toBe(LARGE_TITLE);
    const home = screen.getByRole('link');
    expect(home).toHaveAttribute('href', '/');
    expect(home).toHaveClass('bg-accent-fill', 'text-accent-fill-fg');
  });
});

describe('large filled surfaces', () => {
  it('fill the primary button with the deep teal, not the bright text accent', () => {
    render(<Button>Go</Button>);
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button).toHaveClass('bg-accent-fill', 'text-accent-fill-fg');
    expect(button).not.toHaveClass('bg-accent');
  });
});
