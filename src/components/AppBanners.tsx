import type { ReactNode } from 'react';
import { useT } from '@/i18n/useT';
import { isStudyScreen, useUpdatePending } from '@/lib/pwaUpdate';
import { usePersistence } from '@/store';

/**
 * Persistent warning while progress is not reaching disk. Not dismissible on
 * purpose: the condition does not go away by itself, and a user who keeps
 * studying under it should keep knowing that this work will not survive.
 */
export function StorageWarning(): ReactNode {
  const { t } = useT();
  const persistence = usePersistence();
  if (persistence === 'ok') return null;
  return (
    <div
      role="alert"
      data-testid="storage-warning"
      className="border-b border-caution/40 bg-caution/10 px-4 py-2 text-center text-sm text-fg"
    >
      {t(persistence === 'unavailable' ? 'err.storageUnavailable' : 'err.saveFailed')}
    </div>
  );
}

/**
 * "A new version is ready" — shown only where reloading is harmless. On a study
 * screen the update waits silently for the user to leave (see `pwaUpdate.ts`).
 */
export function UpdatePrompt({ pathname }: { readonly pathname: string }): ReactNode {
  const { t } = useT();
  const pending = useUpdatePending();
  if (!pending || isStudyScreen(pathname)) return null;
  return (
    <div
      role="status"
      data-testid="update-prompt"
      className="flex items-center justify-center gap-3 border-b border-line bg-surface-raised px-4 py-2 text-sm text-fg"
    >
      <span>{t('pwa.updateReady')}</span>
      <button
        type="button"
        className="min-h-touch rounded-lg px-3 font-semibold text-accent underline"
        onClick={() => window.location.reload()}
      >
        {t('pwa.reload')}
      </button>
    </div>
  );
}
