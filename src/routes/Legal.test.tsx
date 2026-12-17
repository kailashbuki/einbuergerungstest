import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { I18nProvider } from '@/i18n/useT';
import type { UiLocale } from '@/types';
import { LEGAL } from '@/config/legal';
import Legal from './Legal';

function renderLegal(uiLocale: UiLocale) {
  render(
    <I18nProvider initialLocale={uiLocale}>
      <MemoryRouter initialEntries={['/legal#datenschutz']}>
        <Legal />
      </MemoryRouter>
    </I18nProvider>,
  );
}

describe('the legal page', () => {
  it('shows the binding German text to a German interface, with both parts and the operator', () => {
    renderLegal('de');
    expect(screen.getByRole('heading', { name: 'Impressum' })).toHaveAttribute('id', 'impressum');
    expect(screen.getByRole('heading', { name: 'Datenschutzerklärung' })).toHaveAttribute('id', 'datenschutz');
    expect(screen.getAllByTestId('legal-operator')[0]).toHaveTextContent(LEGAL.email);
  });

  it('shows the English translation to everyone else, marked as such, and switches to German', () => {
    renderLegal('tr');
    expect(screen.getByText('This is a translation. The German version is binding.')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('legal-switch'));
    expect(screen.getByRole('heading', { name: 'Datenschutzerklärung' })).toBeInTheDocument();
  });

  // Every service that receives anything from the app is named in the policy.
  it('names every service the app sends data to', () => {
    renderLegal('de');
    const text = screen.getByTestId('legal').textContent ?? '';
    for (const service of ['GitHub', 'GoatCounter', 'Firebase', 'Web3Forms', 'PayPal']) expect(text).toContain(service);
    expect(text).toContain('keine Cookies');
  });

  it('marks missing operator details visibly rather than leaving them blank', () => {
    renderLegal('de');
    const operator = screen.getAllByTestId('legal-operator')[0]!.textContent ?? '';
    // One placeholder per missing part (name, address), never a silent blank.
    const missing = (LEGAL.name === null ? 1 : 0) + (LEGAL.address === null ? 1 : 0);
    expect(operator.split('[noch einzutragen').length - 1).toBe(missing);
    if (LEGAL.name !== null) expect(operator.startsWith(LEGAL.name)).toBe(true);
    for (const line of LEGAL.address ?? []) expect(operator).toContain(line);
  });
});
