import type { Metadata, Viewport } from 'next';
import './mobile.css';

export const metadata: Metadata = {
  title: 'Samhita Mobile — companion workspace',
  description: 'Touch-first Samhita companion: matters, evidence-linked reader, review table, sources, Merge Studio and AI composer.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#ece8e0',
};

export default function MobileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
