import { notFound } from 'next/navigation';
import ClientPage from './ClientPage';
import { db } from '../../lib/firebaseAdmin';
import { toClientCatalogConfig } from '../../lib/catalog/resolve';
import { resolveCommerce } from '../../lib/commerceResolver';
import { toClientEcometriConfig } from '../../lib/ecometri/normalize';

const RENDER_API = process.env.NEXT_PUBLIC_RENDER_API || '';

// Cache re-validation interval (ISR). Refreshes data automatically from Firestore every 30 seconds
export const revalidate = 30; 

export default async function ComercioServerPage({ params }: { params: { comercio: string } }) {
  if (!db) return <div>DB Missing</div>;

  let resolved = null;
  try {
    resolved = await resolveCommerce(params.comercio);
  } catch (error: any) {
    return (
      <div className="p-10 text-white text-center flex flex-col items-center justify-center min-h-screen bg-black">
         <h1 className="text-3xl font-bold mb-4 text-red-500">Error 500 Capturado 🛑</h1>
         <pre className="text-left bg-zinc-900 p-4 rounded text-red-400 text-sm overflow-auto max-w-[80vw]">
             {error?.message || error?.toString()}
         </pre>
      </div>
    );
  }

  if (!resolved) {
    notFound();
  }

  const { commerceId, data } = resolved;

  // Prevent maps from throwing map is not a function
  let safeButtons = data?.buttons;
  if (!Array.isArray(safeButtons)) {
      safeButtons = [];
  }

  // Scrape precise channel images on the server to spare the client
  const enhancedButtons = await Promise.all(safeButtons.map(async (btn: any) => {
    let scrapedImage = null;
    if (btn.url && btn.url.includes('whatsapp.com/channel/')) {
      try {
        const resp = await fetch(btn.url, { next: { revalidate: 3600 } });
        const html = await resp.text();
        const imageMatch = html.match(/<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i) || html.match(/<meta[^>]*content="([^"]+)"[^>]*property="og:image"/i);
        if (imageMatch && imageMatch[1]) {
           // Fix Facebook HTML entity escaping for ampersands which breaks hash signatures in Whatsapp CDNs
           scrapedImage = imageMatch[1].replace(/&amp;/g, '&');
        }
      } catch(e) { console.error("Scrape Error:", e) }
    }
    return { ...btn, scrapedImage };
  }));

  const safeData = {
    ...data,
    buttons: enhancedButtons,
    catalog: toClientCatalogConfig(data),
    ecometri: toClientEcometriConfig(data?.ecometri),
    surtio: undefined,
  };

  return <ClientPage commerceId={commerceId} data={safeData} themeHex={data?.themeHex || '#4F46E5'} RENDER_API={RENDER_API} />;
}
