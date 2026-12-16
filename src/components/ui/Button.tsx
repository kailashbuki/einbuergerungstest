import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';

/** Text colour for `secondary` and `ghost`; `primary` always uses the accent pair. */
export type ButtonTone = 'default' | 'accent' | 'muted' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  /**
   * The text colour, chosen here rather than through `className`: classes are
   * joined, not merged, so a caller's `text-accent` would lose to the
   * variant's own `text-fg` whenever Tailwind happens to emit it later.
   */
  readonly tone?: ButtonTone;
  /**
   * A ghost button whose text lines up with the content edge, as a link
   * would: a little padding is kept for the hover fill and the hit area,
   * and pulled back by the same amount on the leading side.
   */
  readonly flush?: boolean;
  readonly children: ReactNode;
  /** React 19 passes `ref` as a plain prop. */
  readonly ref?: Ref<HTMLButtonElement>;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-accent-fill text-accent-fill-fg hover:opacity-90 active:opacity-80',
  secondary: 'bg-surface-raised border border-line hover:bg-surface',
  ghost: 'bg-transparent hover:bg-surface-raised',
};

const TONE_CLASSES: Record<ButtonTone, string> = {
  default: 'text-fg',
  accent: 'text-accent',
  muted: 'text-fg-muted',
  danger: 'text-wrong',
};

/**
 * The button look, also for a `<Link>` that has to read as one of these
 * buttons (a navigation is a link, not a button posing as one).
 */
export function buttonClassName(
  variant: ButtonVariant = 'primary',
  className?: string,
  { tone = 'default', flush = false }: { readonly tone?: ButtonTone; readonly flush?: boolean } = {},
): string {
  return [
    'inline-flex min-h-touch min-w-touch items-center justify-center gap-2 rounded-xl py-3',
    flush ? '-ms-3 px-3' : 'px-5',
    'text-base font-medium transition-opacity disabled:opacity-50 disabled:pointer-events-none',
    VARIANT_CLASSES[variant],
    variant === 'primary' ? '' : TONE_CLASSES[tone],
    className,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Primary interactive CTA. Always at least 44x44 for thumb reach; caller supplies layout (width/position). */
export function Button({
  variant = 'primary',
  tone = 'default',
  flush = false,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button type="button" className={buttonClassName(variant, className, { tone, flush })} {...rest}>
      {children}
    </button>
  );
}
