// jsdom has no IndexedDB; this installs an in-memory implementation on
// globalThis and must come before anything that opens the database.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { I18nProvider } from '@/i18n/useT';
import { useAppStore } from '@/store';
import { closeDb, deleteDb } from '@/lib/db';
import Settings from './Settings';

/**
 * Pin the sync panel to its unconfigured state. Settings is rendered here to
 * test the *settings* behaviour, and a configured Firebase config would
 * otherwise have `SyncStatusCard` try to sign in and talk to the network on
 * mount. The configured branch is covered in `src/lib/sync/*.test.ts`.
 */
vi.mock('@/lib/firebase', () => ({
  isFirebaseConfigured: (): boolean => false,
  getFirebase: (): Promise<null> => Promise.resolve(null),
}));

/**
 * Same reset pattern as `src/store/index.test.ts`: the Zustand singleton is
 * reset AND IndexedDB is deleted before every test, so nothing leaks between
 * cases.
 */
async function freshStore(): Promise<void> {
  await closeDb();
  await deleteDb();
  useAppStore.setState({
    hydrated: false,
    settings: {
      state: null,
      uiLocale: 'en',
      translation: 'off',
      alwaysShowTranslation: false,
      mockTranslations: false,
      recallFirst: true,
      tts: true,
      ttsAutoplay: false,
      theme: 'system',
      onboarded: false,
      updatedAt: 0,
    },
    progress: {},
    sessions: [],
    mocks: [],
    practiceDays: {},
    badges: {},
    xp: 0,
  });
  await useAppStore.getState().hydrate();
}

function renderSettings() {
  return render(
    <I18nProvider initialLocale="en">
      <MemoryRouter>
        <Settings />
      </MemoryRouter>
    </I18nProvider>,
  );
}

beforeEach(async () => {
  await freshStore();
  // `saveSettings` defaults (schema.ts) leave `uiLocale: 'de'` and
  // `recallFirst: false` — pin the fields under test explicitly so each case
  // starts from a known baseline rather than the raw on-disk defaults.
  await useAppStore.getState().patchSettings({
    state: 'BW',
    onboarded: true,
    uiLocale: 'en',
    recallFirst: true,
    tts: true,
  });
});

afterEach(() => {
  cleanup();
});

describe('Settings', () => {
  it('toggles recallFirst immediately and never renders a save button', async () => {
    const user = userEvent.setup();
    renderSettings();

    const toggle = await screen.findByRole('switch', { name: 'Recall first' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(useAppStore.getState().settings.recallFirst).toBe(true);

    await user.click(toggle);

    await waitFor(() => expect(useAppStore.getState().settings.recallFirst).toBe(false));
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Save')).not.toBeInTheDocument();
  });

  it('changes the interface language and writes settings.uiLocale immediately, with no reload', async () => {
    const user = userEvent.setup();
    renderSettings();

    expect(useAppStore.getState().settings.uiLocale).toBe('en');

    const deutschOption = await screen.findByRole('radio', { name: 'Deutsch' });
    await user.click(deutschOption);

    await waitFor(() => expect(useAppStore.getState().settings.uiLocale).toBe('de'));
  });

  it('gives the theme choice one tab stop and arrow keys', async () => {
    const user = userEvent.setup();
    renderSettings();
    const group = await screen.findByRole('radiogroup', { name: 'Theme' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual([within(group).getByRole('radio', { checked: true })]);
    within(group).getByRole('radio', { checked: true }).focus();
    await user.keyboard('{ArrowLeft}');
    await waitFor(() => expect(useAppStore.getState().settings.theme).toBe('dark'));
  });

  it('shows a focus ring on Import, whose real control is a visually hidden file input', async () => {
    renderSettings();
    const input = (await screen.findByLabelText('Import progress')) as HTMLInputElement;
    expect(input).toHaveClass('peer', 'sr-only');
    // `peer-*` only styles a later sibling: the label must come after the input.
    const label = input.nextElementSibling;
    expect(label?.tagName).toBe('LABEL');
    expect(label?.getAttribute('for')).toBe(input.id);
    expect(label?.className).toContain('peer-focus-visible:outline');
  });

  it('switching Bundesland is lossless and shows the carry-over note', async () => {
    const t0 = Date.UTC(2026, 0, 10, 9, 0, 0);
    await useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 }, t0);
    await useAppStore.getState().answer('BW01', { correct: true, hintsUsed: 0 }, t0 + 1_000);
    const bwBefore = useAppStore.getState().progress['BW01'];
    const fedBefore = useAppStore.getState().progress['F001'];

    const user = userEvent.setup();
    renderSettings();

    await user.click(await screen.findByRole('button', { name: 'Change Bundesland' }));
    const bayern = await screen.findByRole('radio', { name: 'Bayern' });
    await user.click(bayern);

    await waitFor(() => expect(useAppStore.getState().settings.state).toBe('BY'));

    // Federal and the previous state's progress are untouched by the switch.
    expect(useAppStore.getState().progress['BW01']).toEqual(bwBefore);
    expect(useAppStore.getState().progress['F001']).toEqual(fedBefore);

    // The carry-over note names the previous state, so users are not afraid to switch.
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Baden-Württemberg'));
  });

  it('resetCurrentState requires confirmation and only clears the active state', async () => {
    const t0 = Date.UTC(2026, 0, 12, 9, 0, 0);
    await useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 }, t0);
    await useAppStore.getState().answer('BW01', { correct: true, hintsUsed: 0 }, t0 + 1_000);

    const user = userEvent.setup();
    renderSettings();

    const resetButton = await screen.findByRole('button', { name: 'Reset Baden-Württemberg only' });
    await user.click(resetButton);

    // Nothing destructive has happened yet — a dialog is required first.
    expect(useAppStore.getState().progress['BW01']).toBeDefined();
    const dialog = await screen.findByRole('alertdialog');

    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() => expect(useAppStore.getState().progress['BW01']).toBeUndefined());
    expect(useAppStore.getState().progress['F001']).toBeDefined();
  });

  it('shows sync.notConfigured with no sign-in control, and nothing throws', async () => {
    renderSettings();

    expect(
      await screen.findByText(
        'Sync is not set up for this copy of the app. Everything else works normally, and your progress is saved on this device.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /sign in/i })).not.toBeInTheDocument();
  });

  it('rejects malformed import JSON and leaves existing progress untouched', async () => {
    await useAppStore.getState().answer('F001', { correct: true, hintsUsed: 0 });

    const user = userEvent.setup();
    renderSettings();

    const input = await screen.findByLabelText('Import progress');
    const file = new File(['{ not valid json'], 'backup.json', { type: 'application/json' });
    await user.upload(input, file);

    expect(await screen.findByText('That file is not a valid backup.')).toBeInTheDocument();
    expect(useAppStore.getState().progress['F001']).toBeDefined();
  });

  // A study aid for an official exam has to disclaim being the official thing,
  // and has to name where the questions came from, somewhere a user can reach.
  // `NOTICE` covers the repo; this covers the app. Settings is one tap from
  // every screen, so if it is not here it is effectively nowhere.
  it('discloses that it is unofficial, and cites the source of the questions', async () => {
    renderSettings();

    const disclaimer = await screen.findByTestId('about-disclaimer');
    expect(disclaimer).toHaveTextContent(/independent, unofficial/i);
    expect(disclaimer).toHaveTextContent(/BAMF/);
    // The denial has to be explicit, not merely the absence of a claim.
    expect(disclaimer).toHaveTextContent(/not affiliated/i);

    const source = await screen.findByTestId('about-source');
    expect(source).toHaveTextContent(/Gesamtfragenkatalog Leben in Deutschland/);
    expect(source).toHaveTextContent(/binding/i);
  });

  it('links the donation page and the legal page from About', async () => {
    renderSettings();
    const donate = await screen.findByTestId('donate');
    expect(donate).toHaveTextContent('Support this project');
    expect(donate).toHaveAttribute('href', 'https://paypal.me/kailashbuki');
    expect(donate).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByTestId('link-impressum')).toHaveAttribute('href', '/legal#impressum');
    expect(screen.getByTestId('link-privacy')).toHaveAttribute('href', '/legal#datenschutz');
  });

  it('opens the feedback form from Send feedback, without printing the address', async () => {
    renderSettings();
    const button = await screen.findByTestId('report-problem');
    expect(button).toHaveTextContent('Send feedback');
    expect(screen.queryByText(/kailash\.buki@gmail\.com/)).toBeNull();
    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Send feedback' });
    expect(within(dialog).getByLabelText('Description of the problem (steps taken and result):')).toHaveFocus();
    expect(within(dialog).getByLabelText('Email address for a reply (optional)')).toBeInTheDocument();
  });

  it('puts every group under its own header, translations and the resets included', async () => {
    renderSettings();
    await screen.findByTestId('about-disclaimer');
    const sections = screen.getAllByTestId('settings-section');
    const headers = sections.map((s) => within(s).getByRole('heading', { level: 2 }).textContent);
    expect(headers).toEqual([
      'Language',
      'Question translations',
      'Bundesland',
      'Practice',
      'Appearance',
      'Your data',
      'Sync across devices',
      'About',
      'Reset',
    ]);
    // Each is a region named by its header.
    for (const s of sections) expect(s).toHaveAccessibleName();
    // The translation list sits under its own header, not under the interface language's.
    const translations = screen.getByRole('region', { name: 'Question translations' });
    expect(within(translations).getByRole('radiogroup', { name: 'Question translations' })).toBeInTheDocument();
    expect(within(translations).getByRole('switch', { name: 'Always show translation' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Reset' })).getAllByText('Reset everything').length,
    ).toBeGreaterThan(0);
  });

  it('shows storage, export, import and snapshots as rows of one group', async () => {
    renderSettings();
    const card = await screen.findByTestId('storage-card');
    expect(card).toHaveClass('divide-y');
    expect(card.children).toHaveLength(4);
    for (const label of ['Export progress', 'Import progress']) {
      expect(within(card).getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it('uses the shared page column and the large title inset', async () => {
    const { container } = renderSettings();
    await screen.findByTestId('about-disclaimer');
    const column = container.firstElementChild!;
    expect(column.className).toContain('max-w-[640px]');
    expect(column.className).toContain('px-4');
    expect(screen.getByRole('heading', { level: 1 }).className).toContain('text-[34px]');
  });
});
