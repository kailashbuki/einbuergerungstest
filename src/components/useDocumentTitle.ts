import { useEffect } from 'react';
import { useT } from '@/i18n/useT';

/**
 * Sets `document.title` to "<title> · <app name>", in the interface language,
 * so a tab, the history list and a screen reader's "where am I" name the screen
 * rather than reading "Einbürgerungstest" everywhere. `null` leaves the title to
 * someone else (the Layout passes `null` on the screens that set their own).
 */
export function useDocumentTitle(title: string | null): void {
  const { t } = useT();
  const app = t('app.name');
  useEffect(() => {
    if (title === null) return;
    const name = title.trim();
    document.title = name.length > 0 && name !== app ? `${name} · ${app}` : app;
  }, [title, app]);
}
