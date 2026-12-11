'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { WhatsappMonoIcon } from '../../components/hub/icons';
import type { CatalogProviderId } from '../../lib/catalog/types';
import { resolveProductEndpoint } from '../../lib/catalog/useCatalogSearch';
import { CANONICAL_SITE_ORIGIN } from '../../lib/commerce/tenant';
import { formatCop } from '../../lib/ecometri/normalize';
import type { ProductDetailDTO, ProductDTO } from '../../lib/ecometri/types';
import { HUB_COPY } from '../../lib/hub/microcopy';
import type { WaChat } from '../../lib/seo/types';
import { buildWhatsappLink } from '../../lib/seo/whatsapp';

interface ProductQuickViewProps {
  commerceId: string;
  provider?: CatalogProviderId;
  waChats?: WaChat[];
  product: ProductDTO | null;
  onClose: () => void;
}

const detailSessionCache = new Map<string, ProductDetailDTO>();

const CloseIcon = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

const CopyIcon = () => (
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
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

const CheckIcon = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    width="13"
    height="13"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="shrink-0"
  >
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const ExternalLinkIcon = () => (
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

const PackageIcon = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    width="34"
    height="34"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="hub-ink-muted"
  >
    <path d="M16.5 9.4 7.55 4.24" />
    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
    <polyline points="3.29 7 12 12 20.71 7" />
    <line x1="12" y1="22" x2="12" y2="12" />
  </svg>
);

export default function ProductQuickView({
  commerceId,
  provider = 'ecometri',
  waChats,
  product,
  onClose,
}: ProductQuickViewProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const skuTextRef = useRef<HTMLSpanElement | null>(null);
  const titleId = useId();
  const [imgFailed, setImgFailed] = useState(false);
  const [detail, setDetail] = useState<ProductDetailDTO | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setImgFailed(false);
    setCopied(false);
  }, [product?.id]);

  // Open/close native modal dialog
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (product) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [product]);

  // Fetch SKU / availability / description lazily only when modal is open
  useEffect(() => {
    const needsDetailFetch =
      Boolean(product && product.slug && commerceId) &&
      (provider === 'surtio' || !product?.sku);

    if (!needsDetailFetch || !product || !product.slug) {
      setDetail(null);
      setLoadingDetail(false);
      return;
    }

    const cacheKey = `${provider}:${commerceId}:${product.slug}`;
    const cached = detailSessionCache.get(cacheKey);
    if (cached) {
      setDetail(cached);
      setLoadingDetail(false);
      return;
    }

    const controller = new AbortController();
    setDetail(null);
    setLoadingDetail(true);

    const endpoint = resolveProductEndpoint(provider);
    const url = `${endpoint}?c=${encodeURIComponent(
      commerceId
    )}&slug=${encodeURIComponent(product.slug)}`;

    fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data: ProductDetailDTO | null) => {
        if (controller.signal.aborted) return;
        if (data && typeof data === 'object') {
          const normalized: ProductDetailDTO = {
            sku: typeof data.sku === 'string' ? data.sku : null,
            inStock: typeof data.inStock === 'boolean' ? data.inStock : null,
            description: typeof data.description === 'string' ? data.description : null,
            priceCop: typeof data.priceCop === 'number' ? data.priceCop : null,
            wholesalePrice:
              typeof data.wholesalePrice === 'number' ? data.wholesalePrice : null,
            wholesaleMin:
              typeof data.wholesaleMin === 'number' ? data.wholesaleMin : null,
          };
          detailSessionCache.set(cacheKey, normalized);
          setDetail(normalized);
        }
      })
      .catch(() => {
        // Graceful degradation: keep search data visible without extra detail
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingDetail(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [commerceId, provider, product]);

  // Fallback for browsers without native closedby="any" (e.g., Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || typeof window === 'undefined') return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  const handleCloseEvent = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    onClose();
  };

  const resolvedSku = detail?.sku ?? product?.sku ?? null;
  const resolvedPriceCop = detail?.priceCop ?? product?.priceCop ?? null;
  const resolvedWholesalePrice =
    detail?.wholesalePrice ?? product?.wholesalePrice ?? null;
  const resolvedWholesaleMin =
    detail?.wholesaleMin ?? product?.wholesaleMin ?? null;
  const resolvedInStock =
    detail?.inStock !== null && detail?.inStock !== undefined
      ? detail.inStock
      : product?.inStock ?? true;
  const resolvedDescription =
    product?.descriptionSource === 'ai'
      ? product?.description ?? detail?.description ?? null
      : detail?.description ?? product?.description ?? null;
  const visibleTitle = product?.displayTitle || product?.title || '';
  const visibleColors = (product?.attributes?.colors || [])
    .map((c) => (c ? c.charAt(0).toUpperCase() + c.slice(1) : ''))
    .filter(Boolean);
  const hasVisibleAttributes = Boolean(
    product?.attributes &&
      (product.attributes.brand ||
        product.attributes.modelRef ||
        visibleColors.length > 0)
  );
  const hasDefinitionRows = Boolean(
    resolvedSku || loadingDetail || hasVisibleAttributes || resolvedDescription
  );

  const handleCopySku = async () => {
    if (!resolvedSku) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(resolvedSku);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
        return;
      }
    } catch {
      // Fall through to manual text selection fallback
    }

    if (skuTextRef.current && typeof window !== 'undefined') {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(skuTextRef.current);
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  };

  const dialogAttrs: Record<string, string> = { closedby: 'any' };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleCloseEvent}
      {...dialogAttrs}
      className="product-quickview hub-section-cream m-auto w-[calc(100%-1.5rem)] max-w-md overflow-hidden p-0"
    >
      {product && (
        <div className="flex max-h-[86vh] w-full flex-col overflow-hidden">
          <div className="hub-surface-stone relative flex aspect-square max-h-[280px] w-full items-center justify-center overflow-hidden">
            {product.imageUrl && !imgFailed ? (
              <img
                src={product.imageUrl}
                alt={visibleTitle}
                width={280}
                height={280}
                className="h-full w-full object-contain"
                onError={() => setImgFailed(true)}
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-2">
                <PackageIcon />
                <span className="text-xs font-medium hub-ink-muted">
                  {HUB_COPY.noImage}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Cerrar detalle de producto"
              autoFocus
              className="hub-pill absolute right-3 top-3 flex h-9 w-9 items-center justify-center"
            >
              <CloseIcon />
            </button>
          </div>

          <div className="flex flex-col gap-3.5 overflow-y-auto p-5">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${
                    resolvedInStock ? 'hub-dot-available' : 'hub-dot-muted'
                  }`}
                />
                <span
                  className={
                    resolvedInStock ? 'hub-status-available' : 'hub-ink-muted'
                  }
                >
                  {resolvedInStock ? 'Disponible' : 'Agotado'}
                </span>
              </div>

              <h1
                id={titleId}
                className="text-lg font-bold leading-snug hub-ink break-words"
              >
                {visibleTitle}
              </h1>

              <div className="flex flex-col gap-1 pt-0.5">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-black tracking-tight hub-ink">
                    {formatCop(resolvedPriceCop)}
                  </span>
                  {resolvedPriceCop !== null && (
                    <span className="text-xs font-semibold uppercase tracking-wider hub-ink-muted">
                      COP
                    </span>
                  )}
                </div>

                {resolvedWholesalePrice !== null && (
                  <div className="flex flex-wrap items-baseline gap-1.5 text-xs font-medium hub-ink-muted">
                    <span>
                      {resolvedWholesaleMin && resolvedWholesaleMin >= 2
                        ? `Al por mayor (desde ${resolvedWholesaleMin} unid.):`
                        : 'Al por mayor:'}
                    </span>
                    <span className="font-bold hub-ink">
                      {formatCop(resolvedWholesalePrice)}
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-wider hub-ink-muted">
                      COP
                    </span>
                  </div>
                )}
              </div>
            </div>

            {hasDefinitionRows && (
              <dl className="flex flex-col text-xs">
                {(resolvedSku || loadingDetail) && (
                  <div className="hub-divider flex items-center justify-between gap-3 py-2.5">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <dt className="font-semibold hub-ink-muted shrink-0">
                        Referencia:
                      </dt>
                      <dd className="min-w-0">
                        {resolvedSku ? (
                          <span
                            ref={skuTextRef}
                            className="font-mono text-sm font-bold hub-ink select-all"
                          >
                            {resolvedSku}
                          </span>
                        ) : (
                          <span className="hub-ink-muted">Consultando</span>
                        )}
                      </dd>
                    </div>

                    {resolvedSku && (
                      <button
                        type="button"
                        onClick={handleCopySku}
                        className="hub-pill inline-flex shrink-0 items-center gap-1.5 px-3 py-1 text-[11px] font-semibold"
                      >
                        {copied ? <CheckIcon /> : <CopyIcon />}
                        <span>{copied ? 'Copiado' : 'Copiar'}</span>
                      </button>
                    )}
                  </div>
                )}

                {product.attributes?.brand && (
                  <div className="hub-divider flex items-baseline justify-between gap-3 py-2">
                    <dt className="font-semibold hub-ink-muted">Marca:</dt>
                    <dd className="font-semibold hub-ink text-right">
                      {product.attributes.brand}
                    </dd>
                  </div>
                )}

                {product.attributes?.modelRef && (
                  <div className="hub-divider flex items-baseline justify-between gap-3 py-2">
                    <dt className="font-semibold hub-ink-muted">Modelo:</dt>
                    <dd className="font-semibold hub-ink text-right">
                      {product.attributes.modelRef}
                    </dd>
                  </div>
                )}

                {visibleColors.length > 0 && (
                  <div className="hub-divider flex items-baseline justify-between gap-3 py-2">
                    <dt className="font-semibold hub-ink-muted">Color:</dt>
                    <dd className="font-semibold hub-ink text-right">
                      {visibleColors.join(', ')}
                    </dd>
                  </div>
                )}

                {resolvedDescription && (
                  <div className="hub-divider flex flex-col gap-1 py-2.5">
                    <dt className="font-semibold hub-ink-muted">Detalles:</dt>
                    <dd className="text-xs leading-relaxed hub-ink break-words">
                      {resolvedDescription}
                    </dd>
                  </div>
                )}
              </dl>
            )}

            <span className="sr-only" aria-live="polite">
              {copied && resolvedSku ? `Codigo ${resolvedSku} copiado` : ''}
            </span>

            <div className="mt-1 flex flex-col items-center gap-2.5">
              {(() => {
                const primaryAdvisor =
                  Array.isArray(waChats) && waChats.length > 0 ? waChats[0] : null;
                const canonicalRefUrl =
                  provider === 'surtio' && product.slug
                    ? `${CANONICAL_SITE_ORIGIN}/p/${product.slug}`
                    : product.productUrl;
                const whatsappHref = primaryAdvisor
                  ? buildWhatsappLink(primaryAdvisor, {
                      displayTitle: visibleTitle,
                      sku: resolvedSku,
                      url: canonicalRefUrl,
                    })
                  : '';
                if (!whatsappHref) return null;
                return (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hub-pill-primary flex w-full items-center justify-center gap-2 px-4 py-3 text-sm font-bold"
                  >
                    <WhatsappMonoIcon size={17} accented />
                    <span>{HUB_COPY.whatsapp}</span>
                  </a>
                );
              })()}

              <a
                href={product.productUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="hub-link-quiet inline-flex items-center justify-center gap-1.5 py-1 text-xs font-semibold"
              >
                <span>{HUB_COPY.viewInCatalog}</span>
                <ExternalLinkIcon />
              </a>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
