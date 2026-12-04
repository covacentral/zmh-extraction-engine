import './globals.css';
import type { Metadata } from 'next';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/next';

export const metadata: Metadata = {
  title: 'BODEGA MAYORISTA MONTERIA | Concentrador Oficial',
  description:
    'Canales oficiales, asesores directos de WhatsApp y catalogo mayorista en Monteria, Cordoba.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es-CO" className="dark">
      <body className="font-sans antialiased overflow-x-hidden">
        {children}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
