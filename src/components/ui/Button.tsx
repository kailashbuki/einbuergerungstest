import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly children: ReactNode;
  /** React 19 passes `ref` as a plain prop. */
  readonly ref?: Ref<HTMLButtonElement>;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-fg hover:opacity-90 active:opacity-80',
  secondary: 'bg-surface-raised text-fg border border-line hover:bg-surface',
  ghost: 'bg-transparent text-fg hover:bg-surface-raised',
};

/**
 * The button look, for a `<Link>` that has to read as one of these buttons (a
 * navigation is a link, not a button posing as one).
 */
export function buttonClassName(variant: ButtonVariant = 'primary', className?: string): string {
  return [
    'inline-flex min-h-touch min-w-touch items-center justify-center gap-2 rounded-xl px-5 py-3',
    'text-base font-medium transition-opacity disabled:opacity-50 disabled:pointer-events-none',
    VARIANT_CLASSES[variant],
    className,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Primary interactive CTA. Always at least 44x44 for thumb reach; caller supplies layout (width/position). */
export function Button({ variant = 'primary', className, children, ...rest }: ButtonProps) {
  const classes = buttonClassName(variant, className);

  return (
    <button type="button" className={classes} {...rest}>
      {children}
    </button>
  );
}
