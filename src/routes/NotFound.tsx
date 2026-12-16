import { Link } from 'react-router-dom';
import { useT } from '@/i18n/useT';
import { PageColumn, PageTitle } from '@/components/ui/Page';

/** A made-up path: the same column and large title as every tab screen, and one way home. */
export default function NotFound() {
  const { t } = useT();
  return (
    <PageColumn className="space-y-4" data-testid="not-found">
      <PageTitle title={t('err.notFound.title')} subtitle={t('err.notFound.desc')} />
      <Link
        to="/"
        className="flex min-h-[50px] items-center justify-center rounded-xl bg-accent-fill px-4 py-3 text-center text-[17px] font-semibold text-accent-fill-fg"
      >
        {t('err.notFound.home')}
      </Link>
    </PageColumn>
  );
}
