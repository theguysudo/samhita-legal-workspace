import type { Metadata } from 'next';
import { Newsreader, Inter, DM_Mono } from 'next/font/google';
import './globals.css';
import { SamhitaProvider } from '@/lib/store';

const display = Newsreader({ subsets: ['latin'], weight: ['400', '500', '600'], style: ['normal', 'italic'], variable: '--font-display', display: 'swap' });
const sans = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-sans', display: 'swap' });
const mono = DM_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-mono', display: 'swap' });
const hindi = { variable: '--font-hindi' };

export const metadata: Metadata = {
  title: 'Samhita — Legal workspace for Mehta & Rao and Iyer & Menon',
  description: 'Samhita is the fictional legal workspace for the Vaidh assignment: evidence-linked editor, real-time review, Merge Studio and the Archive shelf.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable} ${hindi.variable}`}>
      <body className="antialiased">
        <SamhitaProvider>{children}</SamhitaProvider>
      </body>
    </html>
  );
}
