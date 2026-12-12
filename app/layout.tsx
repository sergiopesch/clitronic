import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Clitronic · Voice for electronics',
  description:
    'Talk to Clitronic about building electronics. Hear an AI-generated answer and see the circuit, pinout or calculation as you listen.',
  keywords: ['electronics', 'hardware', 'openai', 'next.js', 'ai ui', 'circuits', 'components'],
  authors: [{ name: 'Sergio Peschiera' }],
  creator: 'Sergio Peschiera',
  openGraph: {
    title: 'Clitronic · Voice for electronics',
    description: 'Ask about circuits out loud. Get spoken answers, pinouts and wiring guides.',
    type: 'website',
    locale: 'en_US',
    siteName: 'Clitronic',
  },
  twitter: {
    card: 'summary',
    title: 'Clitronic · Voice for electronics',
    description: 'Explore circuits and components through voice and visual answers.',
  },
  appleWebApp: {
    capable: true,
    title: 'Clitronic',
    statusBarStyle: 'black-translucent',
  },
  applicationName: 'Clitronic',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#05070a',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-surface-0 text-text-primary min-h-screen antialiased">{children}</body>
    </html>
  );
}
