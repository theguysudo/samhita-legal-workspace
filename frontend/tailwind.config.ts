import type { Config } from 'tailwindcss';

// Palette mirrors the Figma "Samhita Design System" (Foundations) tokens.
const config: Config = {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // shadcn/ui semantic tokens (mapped to CSS variables in app/globals.css)
        background: 'hsl(var(--background) / <alpha-value>)',
        foreground: 'hsl(var(--foreground) / <alpha-value>)',
        card: { DEFAULT: 'hsl(var(--card) / <alpha-value>)', foreground: 'hsl(var(--card-foreground) / <alpha-value>)' },
        popover: { DEFAULT: 'hsl(var(--popover) / <alpha-value>)', foreground: 'hsl(var(--popover-foreground) / <alpha-value>)' },
        primary: { DEFAULT: 'hsl(var(--primary) / <alpha-value>)', foreground: 'hsl(var(--primary-foreground) / <alpha-value>)' },
        secondary: { DEFAULT: 'hsl(var(--secondary) / <alpha-value>)', foreground: 'hsl(var(--secondary-foreground) / <alpha-value>)' },
        muted: { DEFAULT: 'hsl(var(--muted) / <alpha-value>)', foreground: 'hsl(var(--muted-foreground) / <alpha-value>)' },
        accent: { DEFAULT: 'hsl(var(--accent) / <alpha-value>)', foreground: 'hsl(var(--accent-foreground) / <alpha-value>)' },
        destructive: { DEFAULT: 'hsl(var(--destructive) / <alpha-value>)', foreground: 'hsl(var(--destructive-foreground) / <alpha-value>)' },
        border: 'hsl(var(--border) / <alpha-value>)',
        input: 'hsl(var(--input) / <alpha-value>)',
        ring: 'hsl(var(--ring) / <alpha-value>)',
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar) / <alpha-value>)',
          foreground: 'hsl(var(--sidebar-foreground) / <alpha-value>)',
          primary: 'hsl(var(--sidebar-primary) / <alpha-value>)',
          'primary-foreground': 'hsl(var(--sidebar-primary-foreground) / <alpha-value>)',
          accent: 'hsl(var(--sidebar-accent) / <alpha-value>)',
          'accent-foreground': 'hsl(var(--sidebar-accent-foreground) / <alpha-value>)',
          border: 'hsl(var(--sidebar-border) / <alpha-value>)',
          ring: 'hsl(var(--sidebar-ring) / <alpha-value>)',
        },
        // Dark liquid-glass palette: paper = deep surfaces, ink = light type.
        paper: { DEFAULT: '#090909', soft: '#131313', deep: '#1c1c1c', dark: '#272727' },
        ink: { DEFAULT: '#f2f2f2', soft: '#c4c4c4', muted: '#9c9c9c', faint: '#8a8a8a', wash: '#ffffff' },
        cobalt: { DEFAULT: '#f2f2f2', deep: '#ffffff', bright: '#d4d4d4', wash: '#2b2b2b' },
        mustard: '#d6d6d6',
        seal: '#b0b0b0',
        moss: '#e6e6e6',
        ochre: '#d0d0d0',
        line: { DEFAULT: '#2a2a2a', strong: '#444444' },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      fontFamily: {
        display: ['var(--font-display)', '"Newsreader"', '"Iowan Old Style"', 'Georgia', 'serif'],
        sans: ['var(--font-sans)', 'Inter', '"Helvetica Neue"', 'Helvetica', 'Arial', 'sans-serif'],
        mono: ['var(--font-mono)', '"DM Mono"', 'ui-monospace', 'Menlo', 'Consolas', 'monospace'],
        hindi: ['var(--font-hindi)', '"Noto Sans Devanagari"', '"Kohinoor Devanagari"', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 0 rgba(255,255,255,0.05), 0 22px 48px -24px rgba(0,0,0,0.65)',
        lift: '0 2px 0 rgba(255,255,255,0.06), 0 30px 64px -28px rgba(0,0,0,0.7)',
        seal: '0 0 0 3px rgba(255,255,255,0.16)',
      },
    },
  },
  plugins: [],
};
export default config;
