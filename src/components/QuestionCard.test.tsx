// jsdom has no IndexedDB; this installs an in-memory implementation on
// globalThis and must come before anything that opens the database.
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { QuestionCard, isPanelQuestion } from './QuestionCard';
import { I18nProvider } from '@/i18n/useT';
import { closeDb, deleteDb } from '@/lib/db';
import { federalQuestions } from '@/lib/deck';
import { useAppStore } from '@/store';
import { eliminatedOptions } from '@/store/session';
import {
  OPTION_KEYS,
  type OptionKey,
  type Question,
  type Settings,
  type TranslationLocale,
  type UiLocale,
} from '@/types';

/** A genuinely empty browser per test: fresh Zustand singleton, fresh IndexedDB. */
async function freshStore(patch: Partial<Settings> = {}): Promise<void> {
  await closeDb();
  await deleteDb();
  useAppStore.setState({
    hydrated: false,
    settings: {
      state: 'BW',
      uiLocale: 'en',
      translation: 'off',
      alwaysShowTranslation: false,
      mockTranslations: false,
      recallFirst: true,
      tts: false,
      ttsAutoplay: false,
      theme: 'system',
      onboarded: true,
      updatedAt: 0,
      ...patch,
    },
    progress: {},
    sessions: [],
    mocks: [],
    practiceDays: {},
    badges: {},
    xp: 0,
  });
  await useAppStore.getState().hydrate();
  // `hydrate` reads the (empty) database back over the settings we just planted,
  // so re-apply them afterwards.
  useAppStore.setState((s) => ({ settings: { ...s.settings, ...patch } }));
}

function renderCard(node: ReactNode, uiLocale: UiLocale = 'en'): void {
  document.documentElement.dir = '';
  render(createElement(I18nProvider, { initialLocale: uiLocale, children: node }));
}

const deck = federalQuestions();

/** A plain prose question (no picture panel) so options are real, translatable text. */
const prose: Question | undefined = deck.find((q) => !isPanelQuestion(q) && q.image === undefined);

beforeEach(async () => {
  await freshStore();
  document.documentElement.dir = '';
  document.documentElement.lang = '';
});

describe('recall-first', () => {
  it('keeps the options out of the DOM until the user asks for them', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: true });
    const user = userEvent.setup();
    renderCard(<QuestionCard question={prose} onAnswer={() => undefined} />);

    // The question is visible…
    expect(screen.getByText(prose.question)).toBeInTheDocument();
    // …but the options are ABSENT, not merely hidden. Visually hiding them would
    // still leak the answer to a screen reader or a tab press, which would
    // destroy the only thing recall-first exists to do.
    for (const key of OPTION_KEYS) {
      expect(screen.queryByText(prose.options[key])).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: /Option A/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Answer in your head first/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show options' }));

    for (const key of OPTION_KEYS) {
      expect(screen.getByText(prose.options[key])).toBeInTheDocument();
    }
  });

  it('shows the options immediately when recall-first is off', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    renderCard(<QuestionCard question={prose} onAnswer={() => undefined} />);

    expect(screen.queryByRole('button', { name: 'Show options' })).not.toBeInTheDocument();
    for (const key of OPTION_KEYS) {
      expect(screen.getByText(prose.options[key])).toBeInTheDocument();
    }
  });

  it('reports the chosen option exactly once per tap', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const chosen: string[] = [];
    const user = userEvent.setup();
    renderCard(<QuestionCard question={prose} onAnswer={(key) => chosen.push(key)} />);

    await user.click(screen.getByText(prose.options.c));
    expect(chosen).toEqual(['c']);
  });
});

describe('localization: UI direction is independent of translation direction', () => {
  it('renders an RTL translation block inside an LTR page without flipping <html dir>', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    const arabic: TranslationLocale = 'ar';
    await freshStore({
      uiLocale: 'en',
      translation: arabic,
      alwaysShowTranslation: true,
      recallFirst: false,
    });

    renderCard(<QuestionCard question={prose} onAnswer={() => undefined} />, 'en');

    // The Arabic table loads asynchronously.
    const block = await waitFor(() => {
      const found = document.querySelector(`[data-translation-locale="${arabic}"]`);
      expect(found).not.toBeNull();
      return found;
    });

    // The translated block carries its own direction…
    expect(block?.getAttribute('dir')).toBe('rtl');
    expect(block?.getAttribute('lang')).toBe('ar');

    // …and the document stays LTR, because the *interface* is English. An English
    // UI showing an Arabic translation is a normal, supported combination: a
    // translation must never flip the page it is embedded in.
    expect(document.documentElement.dir).toBe('ltr');

    // The German original is still on screen — the real exam is German-only, so
    // the translation is an aid alongside it, never a replacement.
    expect(screen.getByText(prose.question)).toBeInTheDocument();
    const german = screen.getByText(prose.question);
    expect(german.getAttribute('lang')).toBe('de');
  });

  it('keeps question and answer translations behind one button', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ translation: 'ar', alwaysShowTranslation: false, recallFirst: false });
    const user = userEvent.setup();
    renderCard(<QuestionCard question={prose} onAnswer={() => undefined} />);

    // Answers in translation would give away the meaning the user is learning,
    // so nothing is translated until they ask.
    const show = await screen.findByRole('button', { name: /: Show translation$/ });
    expect(document.querySelectorAll('[data-translation-locale]')).toHaveLength(0);

    await user.click(show);
    const options = OPTION_KEYS.map((key) => screen.getByText(prose.options[key]).closest('button'));
    for (const option of options) {
      expect(option?.querySelector('[data-translation-locale="ar"]')).not.toBeNull();
    }
    expect(document.querySelectorAll('[data-translation-locale]')).toHaveLength(1 + OPTION_KEYS.length);

    await user.click(screen.getByRole('button', { name: /: Hide translation$/ }));
    expect(document.querySelectorAll('[data-translation-locale]')).toHaveLength(0);
  });

  it('shows question and answer translations straight away with "always show"', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ translation: 'ar', alwaysShowTranslation: true, recallFirst: false });
    renderCard(<QuestionCard question={prose} onAnswer={() => undefined} />);

    await waitFor(() =>
      expect(document.querySelectorAll('[data-translation-locale]')).toHaveLength(1 + OPTION_KEYS.length),
    );
    expect(screen.queryByRole('button', { name: /: Show translation$/ })).not.toBeInTheDocument();
  });

  it('lets the question and its translation scroll with the page: nothing in the card is sticky', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ translation: 'ar', alwaysShowTranslation: true, recallFirst: false });
    renderCard(<QuestionCard question={prose} onAnswer={() => undefined} />);

    const head = await screen.findByTestId('question-head');
    expect(head).toContainElement(screen.getByRole('heading', { name: prose.question }));
    await waitFor(() => expect(head.querySelector('[data-translation-locale="ar"]')).not.toBeNull());
    // A pinned three-line question covered the tools and pushed the answer away.
    for (const el of [head, ...head.querySelectorAll('*')])
      expect(el.getAttribute('class') ?? '').not.toMatch(/\bsticky\b/);
  });

  it('renders no translation block at all when translation is off', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ translation: 'off', recallFirst: false });
    renderCard(<QuestionCard question={prose} onAnswer={() => undefined} />);

    expect(screen.queryByRole('button', { name: /: Show translation$/ })).not.toBeInTheDocument();
    expect(document.querySelector('[data-translation-locale]')).toBeNull();
  });
});

describe('hint ladder', () => {
  it("shows the question's own hint at step 1, and its translation only while the translation is open", async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ translation: 'ar', alwaysShowTranslation: false, recallFirst: false });
    const withHint: Question = { ...prose, hint: 'Denk an das Ende eines Krieges.' };
    const user = userEvent.setup();
    renderCard(<QuestionCard question={withHint} hintsUsed={1} onHint={() => undefined} onAnswer={() => undefined} />);

    expect(screen.getByTestId('hint-text')).toHaveTextContent('Denk an das Ende eines Krieges.');
    expect(screen.queryByText(/This is a .* question/)).not.toBeInTheDocument();

    const show = await screen.findByRole('button', { name: /: Show translation$/ });
    const hintSection = (): HTMLElement => screen.getByTestId('hint-step-1');
    expect(hintSection().querySelector('[data-translation-locale]')).toBeNull();
    await user.click(show);
    // The shipped Arabic table may or may not have a hint for this question; the
    // block appears exactly when it does.
    const { loadQuestionTranslations } = await import('@/i18n');
    const translated = (await loadQuestionTranslations('ar'))?.[prose.id]?.hint;
    expect(hintSection().querySelector('[data-translation-locale="ar"]') !== null).toBe(translated !== undefined);
  });

  it('falls back to the topic when a question has no hint', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const { hint: _drop, ...noHint } = prose;
    renderCard(<QuestionCard question={noHint} hintsUsed={1} onHint={() => undefined} onAnswer={() => undefined} />);
    expect(screen.queryByTestId('hint-text')).not.toBeInTheDocument();
    expect(screen.getByText(/This is a .* question/)).toBeInTheDocument();
  });

  it('eliminates the same two options on every re-render', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });

    // Step 2 is the 50/50: two of the three wrong options struck out.
    const expected = eliminatedOptions(prose.id, prose.solution, 2);
    expect(expected).toHaveLength(2);
    expect(expected).not.toContain(prose.solution);

    const view = render(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: <QuestionCard question={prose} hintsUsed={2} onHint={() => undefined} onAnswer={() => undefined} />,
      }),
    );

    const struckLetters = (): readonly string[] =>
      (screen.getByTestId('hint-eliminated').getAttribute('data-letters') ?? '')
        .split(' ')
        .filter((part) => part.length > 0);

    const first = struckLetters();
    expect(first).toHaveLength(2);

    // Re-render five times. A hint seeded from the clock or from Math.random
    // would let the user leave and come back until the distractor they were
    // unsure about happened to be removed.
    for (let i = 0; i < 5; i += 1) {
      view.rerender(
        createElement(I18nProvider, {
          initialLocale: 'en',
          children: <QuestionCard question={prose} hintsUsed={2} onHint={() => undefined} onAnswer={() => undefined} />,
        }),
      );
      expect(struckLetters()).toEqual(first);
    }

    // The eliminated options are also unclickable, so the 50/50 is real.
    for (const key of expected) {
      const button = screen.getByText(prose.options[key]).closest('button');
      expect(button).toBeDisabled();
    }
    const solutionButton = screen.getByText(prose.options[prose.solution]).closest('button');
    expect(solutionButton).not.toBeDisabled();
  });

  it('never offers a hint when the card has no hint handler (mock exam)', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    renderCard(<QuestionCard question={prose} bare onAnswer={() => undefined} />);

    expect(screen.queryByRole('button', { name: 'Hint' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /note/i })).not.toBeInTheDocument();
  });
});

describe('picture-panel questions', () => {
  it('recognises the composite-image questions whose options are bare panel numbers', () => {
    const panels = deck.filter(isPanelQuestion);
    expect(panels.length).toBeGreaterThan(0);
    for (const q of panels) {
      expect(q.image).toBeDefined();
      for (const key of OPTION_KEYS) expect(q.options[key].trim()).toMatch(/^\d+$/);
    }
    // Numeric options WITHOUT an image are genuine answers ("how many states?")
    // and must still be treated as prose.
    const numericNoImage = deck.filter(
      (q) => q.image === undefined && OPTION_KEYS.every((k) => /^\d+$/.test(q.options[k].trim())),
    );
    for (const q of numericNoImage) expect(isPanelQuestion(q)).toBe(false);
  });
});

describe('drill tools', () => {
  it('opens the note from its tool, saves it as a line named by the note, says so, and returns focus', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const user = userEvent.setup();
    renderCard(<QuestionCard question={prose} onAnswer={() => undefined} />);

    const tool = screen.getByRole('button', { name: 'Note' });
    expect(tool).toHaveAttribute('aria-expanded', 'false');
    await user.click(tool);
    expect(tool).toHaveAttribute('aria-expanded', 'true');
    const field = screen.getByRole('textbox', { name: 'Note' });
    expect(field).toHaveFocus();
    await user.type(field, 'Grundgesetz 1949');
    await user.click(screen.getByRole('button', { name: 'Save note' }));

    expect(screen.queryByRole('textbox')).toBeNull();
    expect(await screen.findByRole('button', { name: /^Note:\s*Grundgesetz 1949$/ })).toBeInTheDocument();
    expect(screen.getByText('Note saved')).toBeInTheDocument();
    await waitFor(() => expect(tool).toHaveFocus());
  });

  it('leaves Enter on "Again in 3" to that button instead of going to Next', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const wrong = OPTION_KEYS.find((k) => k !== prose.solution)!;
    let next = 0;
    renderCard(
      <QuestionCard
        question={prose}
        answered
        chosen={wrong}
        onAnswer={() => undefined}
        onNext={() => (next += 1)}
        requeueState="offer"
        onRequeue={() => undefined}
      />,
    );
    const again = screen.getByRole('button', { name: 'Ask me this again in 3 questions' });
    again.focus();
    fireEvent.keyDown(again, { key: 'Enter' });
    expect(next).toBe(0);
    const nextButton = screen.getByRole('button', { name: 'Next' });
    nextButton.focus();
    fireEvent.keyDown(nextButton, { key: 'Enter' });
    expect(next).toBe(1);
  });

  it('closes the note editor on Escape, keeping what was saved, and returns focus to the tool', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const user = userEvent.setup();
    renderCard(<QuestionCard question={prose} onAnswer={() => undefined} />);
    const tool = screen.getByRole('button', { name: 'Note' });
    await user.click(tool);
    await user.type(screen.getByRole('textbox', { name: 'Note' }), 'draft');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(tool).toHaveAttribute('aria-expanded', 'false');
    // Escape is Cancel: nothing was written.
    expect(useAppStore.getState().progress[prose.id]?.note ?? '').toBe('');
    await waitFor(() => expect(tool).toHaveFocus());
  });

  it('says whether the hint panel is open, like the other tools, and its button is a full touch target', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const user = userEvent.setup();
    function Stateful(): ReactNode {
      const [used, setUsed] = useState(0);
      return (
        <QuestionCard
          question={prose!}
          hintsUsed={used}
          onHint={() => setUsed((n) => n + 1)}
          onAnswer={() => undefined}
        />
      );
    }
    renderCard(<Stateful />);
    const tool = screen.getByRole('button', { name: 'Hint' });
    expect(tool).toHaveAttribute('aria-expanded', 'false');
    await user.click(tool);
    expect(tool).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Show hint 2 of 3/ })).toHaveClass('min-h-touch');
  });

  it('gives hint 1 on the first tap of Hint, and the next hint on every tap after', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const user = userEvent.setup();
    function Stateful(): ReactNode {
      const [used, setUsed] = useState(0);
      return (
        <QuestionCard
          question={prose!}
          hintsUsed={used}
          onHint={() => setUsed((n) => n + 1)}
          onAnswer={() => undefined}
        />
      );
    }
    renderCard(<Stateful />);
    const tool = screen.getByRole('button', { name: 'Hint' });
    // The cost is the tooltip before any hint is taken.
    expect(tool).toHaveAttribute(
      'title',
      'A hint resets this question: it takes two more answers without hints to count as mastered.',
    );
    expect(screen.queryByRole('region', { name: 'Hint' })).toBeNull();

    await user.click(tool);
    expect(screen.getByTestId('hint-step-1')).toBeInTheDocument();
    // And a line under the hints, for a touch screen.
    expect(screen.getByTestId('hint-cost')).toHaveTextContent(/to count as mastered/);

    // The second tap is the next hint, not a close.
    await user.click(tool);
    expect(screen.getByTestId('hint-eliminated')).toBeInTheDocument();
    await user.click(tool);
    expect(tool).toHaveAttribute('aria-disabled', 'true');
    await user.click(tool);
    expect(screen.getByTestId('hint-step-1')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Hint' })).getAllByRole('listitem')).toHaveLength(3);
  });

  it('gives no hint from the tool once the question is answered', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const user = userEvent.setup();
    let hints = 0;
    renderCard(
      <QuestionCard
        question={prose}
        answered
        chosen={prose.solution}
        hintsUsed={0}
        onHint={() => (hints += 1)}
        onAnswer={() => undefined}
      />,
    );
    const tool = screen.getByRole('button', { name: 'Hint' });
    expect(tool).toHaveAttribute('aria-disabled', 'true');
    await user.click(tool);
    await user.click(tool);
    expect(hints).toBe(0);
  });

  it('moves focus into the hint panel when the last hint removes its button', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const user = userEvent.setup();
    function Stateful(): ReactNode {
      const [used, setUsed] = useState(2);
      return (
        <QuestionCard
          question={prose!}
          hintsUsed={used}
          onHint={() => setUsed((n) => n + 1)}
          onAnswer={() => undefined}
        />
      );
    }
    renderCard(<Stateful />);
    await user.click(screen.getByRole('button', { name: 'Show hint 3 of 3' }));
    expect(screen.queryByRole('button', { name: /Show hint/ })).toBeNull();
    expect(screen.getByRole('region', { name: 'Hint' })).toHaveFocus();
  });

  it('keeps the hint to one compact block: the hint, what it cost, then the next step', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const withHint: Question = { ...prose, hint: 'Denk an die Länder.' };
    const user = userEvent.setup();
    function Stateful(): ReactNode {
      const [used, setUsed] = useState(0);
      return (
        <QuestionCard
          question={withHint}
          hintsUsed={used}
          onHint={() => setUsed((n) => n + 1)}
          onAnswer={() => undefined}
        />
      );
    }
    renderCard(<Stateful />);
    await user.click(screen.getByRole('button', { name: 'Hint' }));
    const panel = screen.getByRole('region', { name: 'Hint' });
    expect(within(panel).getByTestId('hint-step-1')).toHaveTextContent(/^Hint 1 of 3: Denk an die Länder\.$/);
    const cost = within(panel).getByTestId('hint-cost');
    const next = within(panel).getByRole('button', { name: 'Show hint 2 of 3' });
    expect(
      within(panel).getByTestId('hint-step-1').compareDocumentPosition(cost) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(cost.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('gives all three hints one shape: "Hint n of 3:" then the body on the same line, no glyph on any row', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const withHint: Question = { ...prose, hint: 'Denk an die Länder.' };
    renderCard(<QuestionCard question={withHint} hintsUsed={3} onHint={() => undefined} onAnswer={() => undefined} />);
    const panel = screen.getByRole('region', { name: 'Hint' });

    // An ordered list of three items, in order, each led by the same label format.
    const steps = within(panel).getAllByRole('listitem');
    expect(steps.map((li) => li.getAttribute('data-testid'))).toEqual(['hint-step-1', 'hint-step-2', 'hint-step-3']);
    expect(steps.map((li) => within(li).getByTestId('hint-label').textContent)).toEqual([
      'Hint 1 of 3:',
      'Hint 2 of 3:',
      'Hint 3 of 3:',
    ]);

    for (const li of steps) {
      // One line: the label opens the same paragraph as the body.
      const line = li.firstElementChild;
      expect(line?.tagName).toBe('P');
      expect(line?.firstElementChild).toBe(within(li).getByTestId('hint-label'));
      expect(line?.textContent?.length ?? 0).toBeGreaterThan(
        (within(li).getByTestId('hint-label').textContent ?? '').length + 1,
      );
      // Same icon treatment on every row: none.
      expect(li.querySelector('svg')).toBeNull();
    }
    expect(panel.querySelector('svg')).toBeNull();

    const struck = eliminatedOptions(withHint.id, withHint.solution, 2).map((k) => k.toUpperCase());
    expect(within(steps[1]!).getByTestId('hint-eliminated')).toHaveTextContent(
      `Two wrong options removed: ${struck[0]} and ${struck[1]}.`,
    );
    expect(steps[2]).toHaveTextContent(`The correct answer is ${withHint.solution.toUpperCase()}.`);
  });

  it("joins the struck options with the UI locale's list format", async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false, uiLocale: 'de' });
    renderCard(
      <QuestionCard question={prose} hintsUsed={2} onHint={() => undefined} onAnswer={() => undefined} />,
      'de',
    );
    const struck = eliminatedOptions(prose.id, prose.solution, 2).map((k) => k.toUpperCase());
    await waitFor(() =>
      expect(screen.getByTestId('hint-eliminated')).toHaveTextContent(
        `Zwei falsche Optionen entfernt: ${struck[0]} und ${struck[1]}.`,
      ),
    );
    expect(screen.getByTestId('hint-step-2')).toHaveTextContent(/^Tipp 2 von 3/);
  });
});

describe('after answering', () => {
  async function answeredCard(translation: 'off' | 'fr'): Promise<{ wrong: OptionKey; others: OptionKey[] }> {
    await freshStore({ recallFirst: false, translation, alwaysShowTranslation: translation !== 'off' });
    const wrong = OPTION_KEYS.find((k) => k !== prose!.solution)!;
    renderCard(<QuestionCard question={prose!} answered chosen={wrong} onAnswer={() => undefined} />);
    return { wrong, others: OPTION_KEYS.filter((k) => k !== wrong && k !== prose!.solution) };
  }
  const row = (key: OptionKey): HTMLElement => document.querySelector(`[data-option="${key}"]`) as HTMLElement;

  it('dims the other options but keeps every translation; "your answer" rides on the translation line', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    const { wrong, others } = await answeredCard('fr');
    await waitFor(() => expect(row(prose.solution).querySelector('[data-translation-locale="fr"]')).not.toBeNull());
    for (const key of others) {
      expect(row(key)).toHaveAttribute('data-visual', 'muted');
      // The wrong options' meanings are worth reading too.
      expect(row(key).querySelector('[data-translation-locale="fr"]')).not.toBeNull();
    }
    const sub = within(row(wrong)).getByTestId('answer-sub');
    expect(sub.querySelector('[data-translation-locale="fr"]')).not.toBeNull();
    // A tag of its own, never "· your answer" left to wrap onto a line by itself.
    const tag = within(sub).getByTestId('your-answer');
    expect(tag).toHaveTextContent(/^your answer$/);
    expect(tag).toHaveClass('whitespace-nowrap');
    expect(sub).not.toHaveTextContent('·');
  });

  it('puts "your answer" on its own line without a translation', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    const { wrong } = await answeredCard('off');
    expect(within(row(wrong)).getByTestId('answer-sub')).toHaveTextContent(/^your answer$/);
  });

  it('offers to report the question once answered, naming it in the email', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    renderCard(<QuestionCard question={prose} answered chosen={prose.solution} onNext={() => undefined} />);
    const link = screen.getByTestId('report-question');
    expect(link).toHaveTextContent('Report this question');
    const href = link.getAttribute('href') ?? '';
    const params = new URLSearchParams(href.slice(href.indexOf('?') + 1));
    expect(params.get('subject')).toBe(`einbt.de – Question ${prose.id}`);
    expect(params.get('body')).toContain(`Question: ${prose.id}`);
    expect(params.get('body')).toContain(prose.question);
  });

  it('offers no report before the answer, nor in the mock exam', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    renderCard(<QuestionCard question={prose} onAnswer={() => undefined} />);
    expect(screen.queryByTestId('report-question')).toBeNull();
    cleanup();
    renderCard(<QuestionCard question={prose} bare answered chosen={prose.solution} onAnswer={() => undefined} />);
    expect(screen.queryByTestId('report-question')).toBeNull();
  });

  it('focuses Next once graded, so Enter goes on', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    renderCard(<QuestionCard question={prose} answered chosen={prose.solution} onNext={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
  });

  it('speaks the verdict from a live region that was there before the answer, and shows none on screen', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const wrong = OPTION_KEYS.find((k) => k !== prose.solution)!;
    const view = render(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: <QuestionCard question={prose} onAnswer={() => undefined} />,
      }),
    );
    const live = screen.getByTestId('verdict');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toBeEmptyDOMElement();
    view.rerender(
      createElement(I18nProvider, {
        initialLocale: 'en',
        children: <QuestionCard question={prose} answered chosen={wrong} onAnswer={() => undefined} />,
      }),
    );
    expect(screen.getByTestId('verdict')).toBe(live);
    expect(live).toHaveTextContent(`Not quite. The correct answer is ${prose.solution.toUpperCase()}.`);
    expect(live).toHaveClass('sr-only');
    expect(within(screen.getByTestId('feedback')).queryByText(/Not quite/)).toBeNull();
  });

  it('shows the topic after the number, and leaves the flag to the session bar when asked', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    renderCard(
      <QuestionCard question={prose} topic="Bundestag und Bundesrat" flagInHeader onAnswer={() => undefined} />,
    );
    expect(screen.getByTestId('question-meta')).toHaveTextContent(`Question ${prose.number} · Bundestag und Bundesrat`);
    expect(screen.queryByRole('button', { name: 'Flag this question' })).toBeNull();
  });
});

describe('hint step 2 line', () => {
  it('names the same two struck options after step 3 as at step 2', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    renderCard(<QuestionCard question={prose} hintsUsed={3} onHint={() => undefined} onAnswer={() => undefined} />);
    const two = eliminatedOptions(prose.id, prose.solution, 2).map((k) => k.toUpperCase());
    expect(two).toHaveLength(2);
    expect(screen.getByTestId('hint-eliminated')).toHaveTextContent(`${two[0]} and ${two[1]}`);
  });
});

describe('German blocks in an RTL interface', () => {
  it('marks the question, every option, the hint and the explanation lang="de" dir="ltr"', async () => {
    const withAll = deck.find((q) => !isPanelQuestion(q) && q.image === undefined && q.explanation.trim().length > 0);
    expect(withAll).toBeDefined();
    if (withAll === undefined) return;
    await freshStore({ uiLocale: 'ar', recallFirst: false });
    const question: Question = { ...withAll, hint: 'Denk an das Grundgesetz.' };
    renderCard(
      <QuestionCard
        question={question}
        answered
        chosen={question.solution}
        hintsUsed={1}
        onHint={() => undefined}
        onAnswer={() => undefined}
      />,
      'ar',
    );
    await waitFor(() => expect(document.documentElement.dir).toBe('rtl'));

    const german: HTMLElement[] = [
      screen.getByRole('heading', { level: 2, name: question.question }),
      ...screen.getAllByTestId('answer-text'),
      screen.getByTestId('hint-text'),
      within(screen.getByTestId('explanation')).getByText(question.explanation),
    ];
    expect(german).toHaveLength(7);
    for (const el of german) {
      expect(el).toHaveAttribute('lang', 'de');
      expect(el).toHaveAttribute('dir', 'ltr');
      expect(el).toHaveClass('text-start');
    }
    expect(screen.getAllByTestId('answer-text').map((el) => el.textContent)).toEqual(
      OPTION_KEYS.map((k) => question.options[k]),
    );
  });
});

describe('keyboard shortcuts behind a dialog', () => {
  /** A stand-in for the session's "End session?" dialog. */
  function Dialog(): ReactNode {
    return (
      <div role="alertdialog" aria-modal="true" aria-label="End session">
        <button type="button">Keep going</button>
      </div>
    );
  }

  it('does not answer on a number key while a modal dialog is open', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const picked: OptionKey[] = [];
    renderCard(
      <>
        <QuestionCard question={prose} onAnswer={(k) => picked.push(k)} />
        <Dialog />
      </>,
    );
    const keep = screen.getByRole('button', { name: 'Keep going' });
    keep.focus();
    fireEvent.keyDown(keep, { key: '1' });
    fireEvent.keyDown(document.body, { key: '2' });
    expect(picked).toEqual([]);
  });

  it('answers on a number key once no dialog is open', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    const picked: OptionKey[] = [];
    renderCard(<QuestionCard question={prose} onAnswer={(k) => picked.push(k)} />);
    fireEvent.keyDown(document.body, { key: '1' });
    expect(picked).toEqual(['a']);
  });

  it('neither advances on Enter nor steals focus from an open dialog once graded', async () => {
    expect(prose).toBeDefined();
    if (prose === undefined) return;
    await freshStore({ recallFirst: false });
    let next = 0;
    function Harness(): ReactNode {
      const [answered, setAnswered] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setAnswered(true)}>
            grade
          </button>
          <QuestionCard
            question={prose!}
            answered={answered}
            chosen={answered ? prose!.solution : null}
            onNext={() => (next += 1)}
          />
          <Dialog />
        </>
      );
    }
    renderCard(<Harness />);
    const keep = screen.getByRole('button', { name: 'Keep going' });
    keep.focus();
    // fireEvent does not move focus, so focus is still in the dialog here.
    fireEvent.click(screen.getByRole('button', { name: 'grade' }));
    // Grading happened behind the dialog: focus stays in it.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument());
    expect(keep).toHaveFocus();
    fireEvent.keyDown(keep, { key: 'Enter' });
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(next).toBe(0);
  });
});
