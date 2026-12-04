import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { toPublicHubData } from '../../../lib/commerce/publicHub';
import { CANONICAL_SITE_ORIGIN, PRIMARY_COMMERCE_ID } from '../../../lib/commerce/tenant';
import { resolveCommerce } from '../../../lib/commerceResolver';
import { formatCop } from '../../../lib/ecometri/normalize';
import { safeJsonLd, safeLog } from '../../../lib/security';
import {
  buildProductJsonLdObject,
  buildProductMetaDescription,
  buildWhatsappLink,
  loadBridgeProduct,
} from '../../../lib/seo';

export const revalidate = 3600;

const getCachedBridgePayload = cache(async (slug: string) => {
  try {
    const [product, resolved] = await Promise.all([
      loadBridgeProduct(slug),
      resolveCommerce(PRIMARY_COMMERCE_ID),
    ]);
    if (!product || !resolved) return null;
    const hub = toPublicHubData(resolved.data, { id: PRIMARY_COMMERCE_ID });
    return { product, hub };
  } catch (err) {
    safeLog('bridge.page', err);
    return null;
  }
});

export async function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Promise<Metadata> {
  const payload = await getCachedBridgePayload(params.slug);
  if (!payload) {
    return {
      robots: { index: false, follow: false },
    };
  }

  const { product, hub } = payload;
  const canonicalUrl = `${CANONICAL_SITE_ORIGIN}/p/${product.handle}`;
  const description = buildProductMetaDescription(product);
  const fullTitle = `${product.displayTitle} | ${hub.businessName}`;

  return {
    title: fullTitle,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: 'website',
      locale: 'es_CO',
      url: canonicalUrl,
      siteName: hub.businessName,
      title: fullTitle,
      description,
      images: product.imageUrl
        ? [{ url: product.imageUrl, alt: product.displayTitle }]
        : undefined,
    },
    twitter: {
      card: product.imageUrl ? 'summary_large_image' : 'summary',
      title: fullTitle,
      description,
      images: product.imageUrl ? [product.imageUrl] : undefined,
    },
  };
}

export default async function BridgeProductPage({
  params,
}: {
  params: { slug: string };
}) {
  const payload = await getCachedBridgePayload(params.slug);
  if (!payload) {
    return notFound();
  }

  const { product, hub } = payload;
  const canonicalUrl = `${CANONICAL_SITE_ORIGIN}/p/${product.handle}`;
  const jsonLdObj = buildProductJsonLdObject(product, canonicalUrl);

  const primaryAdvisor = hub.waChats.length > 0 ? hub.waChats[0] : null;
  const whatsappHref = primaryAdvisor
    ? buildWhatsappLink(primaryAdvisor, {
        displayTitle: product.displayTitle,
        sku: product.sku,
        url: canonicalUrl,
      })
    : '';

  return (
    <main className="min-h-screen w-full bg-black text-white px-3.5 py-6 flex flex-col items-center font-sans">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLdObj) }}
      />

      <div className="w-full max-w-md flex flex-col gap-5">
        <nav aria-label="Navegacion al concentrador" className="w-full">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-semibold text-white/65 hover:text-white transition-colors"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="15 18 9 12 15 6" />
            </svg>
            <span>{hub.businessName} · Concentrador oficial</span>
          </Link>
        </nav>

        <article className="w-full rounded-3xl bg-zinc-950 border border-white/[0.1] overflow-hidden flex flex-col">
          <div className="w-full aspect-square max-h-[340px] bg-zinc-900 flex items-center justify-center overflow-hidden">
            {product.imageUrl ? (
              <img
                src={product.imageUrl}
                alt={product.displayTitle}
                className="w-full h-full object-contain bg-zinc-950"
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 text-white/35">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="36"
                  height="36"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M16.5 9.4 7.55 4.24" />
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                  <polyline points="3.29 7 12 12 20.71 7" />
                  <line x1="12" y1="22" x2="12" y2="12" />
                </svg>
                <span className="text-xs font-medium">Imagen referencial no disponible</span>
              </div>
            )}
          </div>

          <div className="p-5 flex flex-col gap-4">
            <header className="flex flex-col gap-1.5">
              {product.availability !== null && (
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 rounded-full ${
                      product.availability === 'InStock' ? 'bg-green-500' : 'bg-zinc-500'
                    }`}
                  />
                  <span
                    className={
                      product.availability === 'InStock' ? 'text-green-400' : 'text-zinc-400'
                    }
                  >
                    {product.availability === 'InStock' ? 'Disponible' : 'Agotado'}
                  </span>
                </div>
              )}

              <h1 className="text-xl font-bold leading-snug text-white break-words">
                {product.displayTitle}
              </h1>

              {(product.brand || product.modelRef || product.sku) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/60 pt-0.5">
                  {product.brand && (
                    <span>
                      Marca: <strong className="font-semibold text-white/90">{product.brand}</strong>
                    </span>
                  )}
                  {product.modelRef && (
                    <span>
                      Modelo:{' '}
                      <strong className="font-semibold text-white/90">{product.modelRef}</strong>
                    </span>
                  )}
                  {product.sku && (
                    <span>
                      Ref: <strong className="font-mono text-white/90">{product.sku}</strong>
                    </span>
                  )}
                </div>
              )}
            </header>

            <section aria-label="Precios de referencia" className="flex flex-col gap-1 pt-1">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-black tracking-tight text-white">
                  {formatCop(product.priceCop)}
                </span>
                {product.priceCop !== null && (
                  <span className="text-xs font-semibold uppercase tracking-wider text-white/40">
                    COP (detal)
                  </span>
                )}
              </div>

              {product.wholesalePrice !== null && (
                <div className="flex flex-wrap items-baseline gap-1.5 text-sm font-medium text-white/70">
                  <span>
                    {product.wholesaleMin && product.wholesaleMin >= 2
                      ? `Al por mayor desde ${product.wholesaleMin} unid.:`
                      : 'Al por mayor:'}
                  </span>
                  <span className="font-bold text-emerald-300">
                    {formatCop(product.wholesalePrice)}
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-white/40">
                    COP
                  </span>
                </div>
              )}
            </section>

            {product.description && (
              <section aria-label="Descripcion del producto" className="pt-1">
                <p className="text-sm leading-relaxed text-white/75 break-words">
                  {product.description}
                </p>
              </section>
            )}

            <div className="pt-2 flex flex-col gap-2.5">
              {whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-green-500 px-4 py-3 text-sm font-bold text-black transition-colors duration-150 hover:bg-green-400"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    className="fill-black shrink-0"
                  >
                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.888-.788-1.489-1.761-1.662-2.062-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.82 9.82 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z" />
                  </svg>
                  <span>Consultar disponibilidad por WhatsApp</span>
                </a>
              )}

              <Link
                href="/"
                className="flex w-full min-h-[44px] items-center justify-center rounded-2xl bg-white/[0.08] px-4 py-2.5 text-xs font-bold text-white transition-colors duration-150 hover:bg-white/[0.14]"
              >
                Buscar mas productos y ver asesores en 1-a.store
              </Link>

              <a
                href={product.externalUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="flex w-full items-center justify-center gap-1.5 py-2 text-xs font-medium text-white/45 hover:text-white/75 transition-colors"
              >
                <span>Ver referencia en catalogo externo</span>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="13"
                  height="13"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                  <polyline points="15 3 21 3 21 9" />
                  <line x1="10" y1="14" x2="21" y2="3" />
                </svg>
              </a>
            </div>
          </div>
        </article>

        {hub.location?.address && (
          <footer className="w-full px-2 text-center text-[11px] text-white/40 leading-relaxed">
            <p className="font-semibold text-white/60">{hub.businessName}</p>
            <p>{hub.location.address}</p>
          </footer>
        )}
      </div>
    </main>
  );
}
