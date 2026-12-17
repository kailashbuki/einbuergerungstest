import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        'surface-raised': 'rgb(var(--color-surface-raised) / <alpha-value>)',
        fg: 'rgb(var(--color-fg) / <alpha-value>)',
        'fg-muted': 'rgb(var(--color-fg-muted) / <alpha-value>)',
        line: 'rgb(var(--color-line) / <alpha-value>)',
        accent: 'rgb(var(--color-accent) / <alpha-value>)',
        'accent-fg': 'rgb(var(--color-accent-fg) / <alpha-value>)',
        'accent-fill': 'rgb(var(--color-accent-fill) / <alpha-value>)',
        'accent-fill-fg': 'rgb(var(--color-accent-fill-fg) / <alpha-value>)',
        'accent-soft': 'rgb(var(--color-accent-soft) / <alpha-value>)',
        correct: 'rgb(var(--color-correct) / <alpha-value>)',
        wrong: 'rgb(var(--color-wrong) / <alpha-value>)',
        caution: 'rgb(var(--color-caution) / <alpha-value>)',
        gold: 'rgb(var(--color-gold) / <alpha-value>)',
        'ladder-mastered': 'rgb(var(--color-ladder-mastered) / <alpha-value>)',
        'ladder-right': 'rgb(var(--color-ladder-right) / <alpha-value>)',
        'ladder-missed': 'rgb(var(--color-ladder-missed) / <alpha-value>)',
        'ladder-track': 'rgb(var(--color-ladder-track) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        arabic: ['"Noto Naskh Arabic"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        devanagari: ['"Noto Sans Devanagari"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      spacing: {
        'safe-bottom': 'env(safe-area-inset-bottom, 0px)',
      },
      minHeight: {
        touch: '44px',
      },
      minWidth: {
        touch: '44px',
      },
    },
  },
  plugins: [],
} satisfies Config;
