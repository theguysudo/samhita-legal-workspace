import type { Config } from 'tailwindcss';

// Palette mirrors the Figma "Samhita Design System" (Foundations) tokens.
const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: { DEFAULT: '#ece8e0', soft: '#f5f2eb', deep: '#e3ddd1', dark: '#d3cbbe' },
        ink: { DEFAULT: '#141414', soft: '#3e3a34', muted: '#6e675c', faint: '#9a9387', wash: '#141414' },
        cobalt: { DEFAULT: '#1f3fb0', deep: '#152c85', bright: '#2c50e0', wash: '#e7ebf8' },
        mustard: '#c9a227',
        seal: '#a63c24',
        moss: '#2f7a58',
        ochre: '#b07d18',
        line: { DEFAULT: '#d3cbbe', strong: '#b9b0a0' },
      },
      fontFamily: {
        display: ['var(--font-display)', '"Newsreader"', '"Iowan Old Style"', 'Georgia', 'serif'],
        sans: ['var(--font-sans)', 'Inter', '"Helvetica Neue"', 'Helvetica', 'Arial', 'sans-serif'],
        mono: ['var(--font-mono)', '"DM Mono"', 'ui-monospace', 'Menlo', 'Consolas', 'monospace'],
        hindi: ['var(--font-hindi)', '"Noto Sans Devanagari"', '"Kohinoor Devanagari"', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 0 rgba(20,20,20,0.04), 0 18px 40px -26px rgba(20,20,20,0.35)',
        lift: '0 2px 0 rgba(20,20,20,0.06), 0 28px 60px -28px rgba(31,63,176,0.45)',
        seal: '0 0 0 3px rgba(166,60,36,0.16)',
      },
    },
  },
  plugins: [],
};
export default config;
