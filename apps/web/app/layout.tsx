import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { LocaleProvider } from '../src/providers/LocaleProvider';
import { SessionProvider } from '../src/providers/SessionProvider';
import '../src/styles/ui.css';
import '../src/styles/app.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'XDealer — B2B FMCG katalogi va diler takliflarini solishtirish',
  description:
    'XDealer — O‘zbekistondagi FMCG mahsulotlari uchun B2B katalog. Turli dilerlarning narxlarini solishtiring, hududingizdagi yetkazib beruvchilarni toping va ular bilan bevosita bog‘laning.',
  applicationName: 'XDealer',
  keywords: [
    'XDealer',
    'B2B FMCG',
    'FMCG katalog',
    'diler narxlari',
    'Namangan',
    'O‘zbekiston',
    'ulgurji savdo',
  ],
  openGraph: {
    type: 'website',
    siteName: 'XDealer',
    title: 'XDealer — B2B FMCG katalogi va diler takliflarini solishtirish',
    description:
      'Yagona FMCG katalogi, bir nechta diler takliflarini solishtirish, narxlar yangiligi va hududiy qidiruv. Diler bilan bevosita bog‘laning.',
    locale: 'uz_UZ',
    alternateLocale: ['ru_RU'],
  },
  twitter: {
    card: 'summary',
    title: 'XDealer — B2B FMCG katalogi va diler takliflarini solishtirish',
    description:
      'Turli dilerlarning FMCG narxlarini solishtiring va hududingizdagi yetkazib beruvchilarni toping.',
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0b2c2a',
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="uz-Latn">
      <body>
        <LocaleProvider>
          <SessionProvider>{children}</SessionProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
