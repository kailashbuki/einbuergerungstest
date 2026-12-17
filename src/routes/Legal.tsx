import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import { PageColumn, PageTitle } from '@/components/ui/Page';
import { LegalDe, LegalEn } from '@/legal/texts';

/**
 * Impressum and privacy policy. German is the binding version; everyone whose
 * interface is not German sees the English translation first, with a switch.
 */
export default function Legal() {
  const { t, uiLocale } = useT();
  const [lang, setLang] = useState<'de' | 'en'>(uiLocale === 'de' ? 'de' : 'en');
  const { hash } = useLocation();
  // The router does not scroll to a #fragment by itself: /legal#datenschutz should open there.
  useEffect(() => {
    if (hash !== '') document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash, lang]);
  return (
    <PageColumn data-testid="legal">
      <PageTitle title={t('legal.title')} />
      <div className="pb-2">
        <button
          type="button"
          onClick={() => setLang(lang === 'de' ? 'en' : 'de')}
          className="inline-flex min-h-touch items-center text-[15px] font-medium text-accent"
          data-testid="legal-switch"
        >
          {lang === 'de' ? 'English version' : 'Deutsche Fassung'}
        </button>
      </div>
      <article
        lang={lang}
        dir="ltr"
        className="legal space-y-3 rounded-xl bg-surface-raised p-4 text-start text-[15px] leading-relaxed text-fg [&_a]:text-accent [&_a]:underline [&_h2]:pt-2 [&_h2]:text-[20px] [&_h2]:font-semibold [&_h3]:pt-1 [&_h3]:font-semibold"
      >
        {lang === 'de' ? <LegalDe /> : <LegalEn />}
      </article>
    </PageColumn>
  );
}
