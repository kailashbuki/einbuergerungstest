import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/useT';
import { useAppStore, useQuestionProgress } from '@/store';
import type { QuestionId } from '@/types';

export interface NoteEditorProps {
  readonly questionId: QuestionId;
  /** Opened from the card's Note tool; the editor closes itself on save or cancel. */
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

/**
 * The user's private note for one question.
 *
 * Collapsed by default — a note is a deliberate act, and an always-open textarea
 * would eat the space the answer buttons need. Closed, a saved note shows as a
 * short line; with none, nothing renders (the Note tool opens the editor). Saving goes
 * through the app store so the note lands on disk and in the sync outbox
 * together; there is no autosave, because a half-typed note syncing to another
 * device is worse than an explicit Save.
 */
export function NoteEditor({ questionId, open, onOpenChange }: NoteEditorProps): ReactNode {
  const { t } = useT();
  const progress = useQuestionProgress(questionId);
  const stored = progress?.note ?? '';
  const setNote = useAppStore((s) => s.setNote);

  const [draft, setDraft] = useState(stored);
  const [savedAt, setSavedAt] = useState(0);

  // Opening starts from what is stored. `stored` is intentionally not a
  // dependency: re-running on every store update would fight the user's typing.
  useEffect(() => {
    if (open) setDraft(stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionId, open]);
  // "Saved" belongs to one question; it survives the editor closing on save.
  useEffect(() => {
    setSavedAt(0);
  }, [questionId]);

  const save = useCallback(() => {
    void setNote(questionId, draft.trim());
    setSavedAt(Date.now());
    onOpenChange(false);
  }, [setNote, questionId, draft, onOpenChange]);

  const remove = useCallback(() => {
    void setNote(questionId, '');
    setDraft('');
    setSavedAt(0);
    onOpenChange(false);
  }, [setNote, questionId, onOpenChange]);

  const fieldId = `note-${questionId}`;

  // One live region for both states, present before it fills, so "Saved" is read out.
  const status = (
    <p aria-live="polite" className="sr-only">
      {savedAt > 0 ? t('q.note.saved') : ''}
    </p>
  );

  if (!open) {
    return (
      <>
        {stored.length > 0 ? (
          <button
            type="button"
            onClick={() => onOpenChange(true)}
            className="flex w-full min-h-touch items-start gap-2 rounded-xl border border-dashed border-line bg-surface-raised px-3 py-2.5 text-start text-sm text-fg"
          >
            <NoteGlyph />
            {/* The note itself is the button's name, after a spoken "Note:". */}
            <span className="sr-only">{t('q.note')}: </span>
            <span className="whitespace-pre-wrap" data-testid="note-text">
              {stored}
            </span>
          </button>
        ) : null}
        {status}
      </>
    );
  }

  return (
    // Escape is Cancel, as in any other editor that opens in place.
    <div
      className="rounded-xl bg-surface-raised p-3"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onOpenChange(false);
      }}
    >
      {status}
      <label htmlFor={fieldId} className="block text-[13px] font-medium uppercase tracking-wide text-fg-muted">
        {t('q.note')}
      </label>
      <textarea
        id={fieldId}
        value={draft}
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        onChange={(event) => {
          setDraft(event.target.value);
          setSavedAt(0);
        }}
        placeholder={t('q.note.placeholder')}
        rows={3}
        className="mt-2 w-full rounded-lg border border-line bg-surface p-2 text-start text-base text-fg placeholder:text-fg-muted"
      />
      <div className="mt-2 flex flex-wrap gap-2">
        <Button onClick={save} className="px-4 py-2 text-sm">
          {t('q.note.save')}
        </Button>
        {stored.length > 0 ? (
          <Button variant="secondary" onClick={remove} className="px-4 py-2 text-sm">
            {t('q.note.delete')}
          </Button>
        ) : null}
        <Button variant="ghost" onClick={() => onOpenChange(false)} className="px-4 py-2 text-sm">
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}

export function NoteGlyph({
  className = 'mt-0.5 h-4 w-4 shrink-0 text-fg-muted',
}: {
  readonly className?: string;
}): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 4h10l4 4v12H5z" />
      <path d="M8.5 12h7M8.5 15.5h5" />
    </svg>
  );
}
