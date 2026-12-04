import './globals.css';
import type { Metadata } from 'next';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/next';

export const metadata: Metadata = {
  title: 'BODEGA MAYORISTA MONTERIA | Concentrador Oficial',
  description:
    'Canales oficiales, asesores directos de WhatsApp y catalogo mayorista en Monteria, Cordoba.',
  verification: {
    google: '9D1bYHZl_UWGDbE9z1g9qD9RV0yt2-qV4KNPynlDSrs',
  },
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
