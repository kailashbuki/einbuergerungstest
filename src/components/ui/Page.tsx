// The one page frame every tab screen shares, so the content width and the
// large title's inset never jump between tabs.
//
//  - `PAGE_COLUMN`: a centred column, at most 640px wide, with a 16px inline
//    inset. On a phone it is the full width less 16px each side; on a desktop
//    it is the same 640px column on every screen.
//  - `LARGE_TITLE`: the 34px bold title that heads a tab screen (there is no
//    app bar: the title is the header, as in the Teal mock). Its end padding
//    keeps a long title clear of the Settings gear `Layout` draws in the same
//    row.
//
// `PageColumn` and `PageTitle` are the components; the class strings are
// exported too for screens that need the classes on an element of their own.

import type { HTMLAttributes, ReactNode } from 'react';

/** Centred 640px column with a 16px inline inset. */
export const PAGE_COLUMN = 'mx-auto w-full max-w-[640px] px-4';

/** The tab screen's large title. Starts at the column's 16px inset; never runs under the gear. */
export const LARGE_TITLE = 'pe-12 text-[34px] font-bold leading-tight text-fg';

/** The app's name as a small label over a title: there is no app bar to carry it. */
export const BRAND_LINE = 'text-[13px] font-semibold uppercase tracking-wide text-accent';

/** The line under the large title. */
export const LARGE_SUBTITLE = 'text-[15px] text-fg-muted';

/** A tab screen's frame: the shared column, with the top and bottom spacing of the large-title layout. */
export function PageColumn({
  children,
  className = '',
  ...rest
}: {
  readonly children: ReactNode;
  readonly className?: string;
} & Omit<HTMLAttributes<HTMLDivElement>, 'className' | 'children'>) {
  return (
    <div className={`${PAGE_COLUMN} pb-4 pt-5 ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}

/** The large title and the line under it. */
export function PageTitle({
  title,
  subtitle,
  brand,
  className = '',
  titleProps,
}: {
  readonly title: ReactNode;
  readonly subtitle?: ReactNode;
  /** The app's name over the title; only the home screen carries it. */
  readonly brand?: string;
  readonly className?: string;
  readonly titleProps?: Readonly<Record<`data-${string}`, string | undefined>>;
}) {
  return (
    <header className={className || undefined}>
      {brand !== undefined ? (
        <p lang="de" dir="ltr" className={`${BRAND_LINE} text-start`} data-testid="brand">
          {brand}
        </p>
      ) : null}
      <h1 className={LARGE_TITLE} {...titleProps}>
        {title}
      </h1>
      {subtitle !== undefined ? <p className={LARGE_SUBTITLE}>{subtitle}</p> : null}
    </header>
  );
}
