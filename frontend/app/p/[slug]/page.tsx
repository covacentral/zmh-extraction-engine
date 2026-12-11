import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { WhatsappMonoIcon } from '../../../components/hub/icons';
import { toPublicHubData } from '../../../lib/commerce/publicHub';
import { CANONICAL_SITE_ORIGIN, PRIMARY_COMMERCE_ID } from '../../../lib/commerce/tenant';
import { resolveCommerce } from '../../../lib/commerceResolver';
import { formatCop } from '../../../lib/ecometri/normalize';
import { HUB_COPY } from '../../../lib/hub/microcopy';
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
  const hasDefinitionRows = Boolean(
    product.sku || product.brand || product.modelRef || product.description
  );

  return (
    <main className="hub-page min-h-screen w-full px-3.5 py-6 flex flex-col items-center font-sans">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLdObj) }}
      />

      <div className="w-full max-w-md flex flex-col gap-4">
        <nav aria-label={hub.businessName} className="w-full">
          <Link
            href="/"
            className="hub-link-quiet inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold"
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
            <span>{hub.businessName}</span>
          </Link>
        </nav>

        <article className="hub-section-cream w-full overflow-hidden flex flex-col">
          <div className="hub-surface-stone w-full aspect-square max-h-[320px] flex items-center justify-center overflow-hidden">
            {product.imageUrl ? (
              <img
                src={product.imageUrl}
                alt={product.displayTitle}
                width={320}
                height={320}
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 hub-ink-muted">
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
                <span className="text-xs font-medium">{HUB_COPY.noImage}</span>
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
                      product.availability === 'InStock'
                        ? 'hub-dot-available'
                        : 'hub-dot-muted'
                    }`}
                  />
                  <span
                    className={
                      product.availability === 'InStock'
                        ? 'hub-status-available'
                        : 'hub-ink-muted'
                    }
                  >
                    {product.availability === 'InStock' ? 'Disponible' : 'Agotado'}
                  </span>
                </div>
              )}

              <h1 className="text-xl font-bold leading-snug hub-ink break-words">
                {product.displayTitle}
              </h1>
            </header>

            <section aria-label="Precios de referencia" className="flex flex-col gap-1">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-black tracking-tight hub-ink">
                  {formatCop(product.priceCop)}
                </span>
                {product.priceCop !== null && (
                  <span className="text-xs font-semibold uppercase tracking-wider hub-ink-muted">
                    COP
                  </span>
                )}
              </div>

              {product.wholesalePrice !== null && (
                <div className="flex flex-wrap items-baseline gap-1.5 text-sm font-medium hub-ink-muted">
                  <span>
                    {product.wholesaleMin && product.wholesaleMin >= 2
                      ? `Al por mayor (desde ${product.wholesaleMin} unid.):`
                      : 'Al por mayor:'}
                  </span>
                  <span className="font-bold hub-ink">
                    {formatCop(product.wholesalePrice)}
                  </span>
                  <span className="text-xs font-semibold uppercase tracking-wider hub-ink-muted">
                    COP
                  </span>
                </div>
              )}
            </section>

            {hasDefinitionRows && (
              <dl className="flex flex-col text-xs">
                {product.sku && (
                  <div className="hub-divider flex items-baseline justify-between gap-3 py-2.5">
                    <dt className="font-semibold hub-ink-muted">Referencia:</dt>
                    <dd className="font-mono text-sm font-bold hub-ink">
                      {product.sku}
                    </dd>
                  </div>
                )}

                {product.brand && (
                  <div className="hub-divider flex items-baseline justify-between gap-3 py-2">
                    <dt className="font-semibold hub-ink-muted">Marca:</dt>
                    <dd className="font-semibold hub-ink text-right">
                      {product.brand}
                    </dd>
                  </div>
                )}

                {product.modelRef && (
                  <div className="hub-divider flex items-baseline justify-between gap-3 py-2">
                    <dt className="font-semibold hub-ink-muted">Modelo:</dt>
                    <dd className="font-semibold hub-ink text-right">
                      {product.modelRef}
                    </dd>
                  </div>
                )}

                {product.description && (
                  <div className="hub-divider flex flex-col gap-1 py-2.5">
                    <dt className="font-semibold hub-ink-muted">Detalles:</dt>
                    <dd className="text-sm leading-relaxed hub-ink break-words">
                      {product.description}
                    </dd>
                  </div>
                )}
              </dl>
            )}

            <div className="pt-1 flex flex-col items-center gap-2.5">
              {whatsappHref && (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hub-pill-primary flex w-full items-center justify-center gap-2 px-4 py-3 text-sm font-bold"
                >
                  <WhatsappMonoIcon size={17} accented />
                  <span>{HUB_COPY.whatsapp}</span>
                </a>
              )}

              <Link
                href="/"
                className="hub-pill flex w-full min-h-[44px] items-center justify-center px-4 py-2.5 text-xs font-bold"
              >
                {HUB_COPY.catalogCta}
              </Link>

              <a
                href={product.externalUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="hub-link-quiet inline-flex items-center justify-center gap-1.5 py-1 text-xs font-semibold"
              >
                <span>{HUB_COPY.viewInCatalog}</span>
                <ExternalLinkIcon />
              </a>
            </div>
          </div>
        </article>

        {hub.location?.address && (
          <footer className="w-full px-2 text-center text-xs hub-ink-on-dark-muted leading-relaxed">
            <p className="font-semibold hub-ink-on-dark">{hub.businessName}</p>
            <p>{hub.location.address}</p>
          </footer>
        )}
      </div>
    </main>
  );
}

function ExternalLinkIcon() {
  return (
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
      className="shrink-0"
    >
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  );
}
