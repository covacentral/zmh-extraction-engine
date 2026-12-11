'use client';
import { useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import HubAdvisors from '../../components/hub/HubAdvisors';
import HubHeader from '../../components/hub/HubHeader';
import HubLinks from '../../components/hub/HubLinks';
import HubLocation from '../../components/hub/HubLocation';
import HubNewsRail from '../../components/hub/HubNewsRail';
import HubSocialRow from '../../components/hub/HubSocialRow';
import { formatHubUrl } from '../../components/hub/icons';
import type { PublicHubButton, PublicHubLocation } from '../../lib/commerce/publicHub';
import type { VisualSearchUiState } from './VisualSearchTrigger';

const EcometriResults = dynamic(() => import('./EcometriResults'), {
  ssr: false,
});

const VisualSearchTrigger = dynamic(() => import('./VisualSearchTrigger'), {
  ssr: false,
});

const VisualSearchPanel = dynamic(() => import('./VisualSearchPanel'), {
  ssr: false,
});

const IDLE_VISUAL_STATE: VisualSearchUiState = {
  status: 'idle',
  previewDataUrl: null,
  items: [],
  hasExactMatch: false,
  detectedLabel: '',
  chips: [],
  degraded: 'none',
};

const SearchIcon = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    width="17"
    height="17"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.3"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="hub-cream-muted shrink-0"
  >
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </svg>
);

/* ─── Safe Matte Brand Contrast Resolver (WCAG >= 4.5:1 vs #FFFFFF) ─── */
function resolveSafeBrandAccent(rawHex?: string): string {
  const FALLBACK = '#1C1917';
  if (typeof rawHex !== 'string') return FALLBACK;
  const clean = rawHex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return FALLBACK;

  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);

  // Mix 74% merchant brand color with 26% warm charcoal (#141210) for matte finish
  const mr = Math.round(r * 0.74 + 0x14 * 0.26);
  const mg = Math.round(g * 0.74 + 0x12 * 0.26);
  const mb = Math.round(b * 0.74 + 0x10 * 0.26);

  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * toLinear(mr) + 0.7152 * toLinear(mg) + 0.0722 * toLinear(mb);
  const whiteContrast = 1.05 / (lum + 0.05);

  if (whiteContrast < 4.5) return FALLBACK;
  return `#${[mr, mg, mb].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

const formatUrl = formatHubUrl;

function classifyFallbackIntent(
  btn: PublicHubButton
): 'channel' | 'wa_chat' | 'social' | 'web' {
  const type = (btn.type || '').toLowerCase();
  const url = (btn.url || '').toLowerCase();
  if (url.includes('channel/') || type === 'channel') return 'channel';
  if (
    type === 'whatsapp' ||
    url.includes('wa.me') ||
    url.includes('api.whatsapp.com') ||
    Boolean(btn.phone)
  ) {
    return 'wa_chat';
  }
  if (
    type === 'instagram' ||
    type === 'tiktok' ||
    type === 'facebook' ||
    type === 'pinterest' ||
    type === 'youtube' ||
    type === 'twitter' ||
    type === 'x'
  ) {
    return 'social';
  }
  return 'web';
}

function matchesQuery(btn: PublicHubButton, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  return (
    (btn.name || '').toLowerCase().includes(q) ||
    (btn.role || '').toLowerCase().includes(q)
  );
}

function resolveLegacyLocation(data: any): PublicHubLocation | null {
  if (data?.location && typeof data.location === 'object') {
    const loc = data.location;
    const label = String(loc.label || loc.address || data?.address || '').trim();
    const lat = typeof loc.lat === 'number' ? loc.lat : null;
    const lng = typeof loc.lng === 'number' ? loc.lng : null;
    if (!label && (lat === null || lng === null)) return null;
    return {
      address: String(loc.address || label),
      label,
      lat,
      lng,
      mapUrl: typeof loc.mapUrl === 'string' ? loc.mapUrl : undefined,
    };
  }
  const fallbackLabel = String(
    data?.address || data?.nomenclatura || data?.direccion || ''
  ).trim();
  if (!fallbackLabel) return null;
  return {
    address: fallbackLabel,
    label: fallbackLabel,
    lat: typeof data?.lat === 'number' ? data.lat : null,
    lng: typeof data?.lng === 'number' ? data.lng : null,
  };
}

export default function ClientPage({ commerceId, data, themeHex, RENDER_API = '' }: any) {
  let { promoJid, buttons = [], promos = [] } = data || {};

  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [visualState, setVisualState] = useState<VisualSearchUiState>(IDLE_VISUAL_STATE);
  const [failedPromos, setFailedPromos] = useState<Record<number, boolean>>({});

  const activeCatalogProvider: 'ecometri' | 'surtio' | null =
    data?.catalog?.provider === 'surtio' || data?.catalog?.provider === 'ecometri'
      ? data.catalog.provider
      : data?.ecometri?.enabled
        ? 'ecometri'
        : null;
  const catalogSearchEnabled = activeCatalogProvider !== null;
  const visualSearchEnabled = Boolean(
    data?.catalog
      ? data.catalog.visualSearchEnabled
      : data?.ecometri?.enabled && data?.ecometri?.visualSearchEnabled
  );

  if (promoJid && (!Array.isArray(promos) || promos.length === 0)) {
    promos = [promoJid];
  }

  /* Catalog CTA visibility */
  const hasCatalogProducts = Boolean(
    (data?.whatsappCatalog?.length) || (data?.compiledCatalog?.length) ||
    (data?.catalogs?.length) || data?.catalogJid
  );
  const hasCustomCatalogConfig = Boolean(data?.catalogButtonUrl || data?.catalogButtonText);
  const isCatalogHidden = data?.hideCatalogButton === true || data?.showCatalogButton === false;
  const showCatalogButton = !isCatalogHidden && (hasCatalogProducts || hasCustomCatalogConfig);

  const typedButtons: PublicHubButton[] = Array.isArray(buttons) ? buttons : [];
  const allWaChats: PublicHubButton[] = Array.isArray(data?.waChats)
    ? data.waChats
    : typedButtons.filter((b) => classifyFallbackIntent(b) === 'wa_chat');
  const baseChannels: PublicHubButton[] = Array.isArray(data?.channels)
    ? data.channels
    : typedButtons.filter((b) => classifyFallbackIntent(b) === 'channel');
  const baseSocials: PublicHubButton[] = Array.isArray(data?.socialLinks)
    ? data.socialLinks
    : typedButtons.filter((b) => classifyFallbackIntent(b) === 'social');
  const baseWebLinks: PublicHubButton[] = Array.isArray(data?.webLinks)
    ? data.webLinks
    : typedButtons.filter((b) => classifyFallbackIntent(b) === 'web');

  const channels = baseChannels.filter((b) => matchesQuery(b, searchQuery));
  const waChats = allWaChats.filter((b) => matchesQuery(b, searchQuery));
  const socials = baseSocials.filter((b) => matchesQuery(b, searchQuery));
  const webLinks = baseWebLinks.filter((b) => matchesQuery(b, searchQuery));

  const resolvedLocation = resolveLegacyLocation(data);
  const safeBrandHex = resolveSafeBrandAccent(themeHex);

  return (
    <main
      className="hub-page flex flex-col items-center px-3.5 py-6 min-h-screen w-full relative font-sans pb-24 overflow-x-hidden"
      style={{ '--theme': themeHex, '--brand-safe': safeBrandHex } as CSSProperties}
    >
      <div className="w-full max-w-md flex flex-col items-center gap-4">
        <HubHeader
          data={{
            businessName: data?.businessName || '',
            avatarJid: data?.avatarJid || '',
            city: data?.city || '',
            category: data?.category || '',
            businessType: data?.businessType || '',
          }}
          renderApi={RENDER_API}
        />

        {/* ── OPTION B: SEAMLESS DUAL-TRAY CATALOG & SEARCH CARD ── */}
        <div className="hub-catalog-card w-full rounded-2xl overflow-hidden">
          <div
            className={`hub-catalog-cream px-4 pt-3.5 pb-3 flex flex-col gap-2 ${
              showCatalogButton ? 'rounded-t-[15px]' : 'rounded-[15px]'
            }`}
          >
            <search className="w-full flex flex-col gap-1">
              <label
                htmlFor="hub-catalog-search"
                className="hub-cream-title text-[13px] font-bold leading-snug cursor-pointer select-none"
              >
                {catalogSearchEnabled || showCatalogButton
                  ? 'Que estas buscando?'
                  : 'Buscar en este comercio'}
              </label>

              <div
                onClick={(e) => {
                  const target = e.target as HTMLElement | null;
                  if (target && !target.closest('button') && target !== searchInputRef.current) {
                    searchInputRef.current?.focus();
                  }
                }}
                className="hub-cream-input-row w-full flex items-center gap-2.5 pb-2 pt-1 min-h-[46px] cursor-text"
              >
                <SearchIcon />

                <input
                  ref={searchInputRef}
                  id="hub-catalog-search"
                  name="q"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (visualState.status !== 'idle') setVisualState(IDLE_VISUAL_STATE);
                  }}
                  placeholder={
                    catalogSearchEnabled
                      ? 'Escribe nombre, marca o modelo...'
                      : 'Canal, asesor o enlace...'
                  }
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="search"
                  className="hub-search-input w-full flex-1 min-w-0 bg-transparent text-base font-medium outline-none leading-snug"
                />

                <div className="flex items-center gap-1 shrink-0">
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        searchInputRef.current?.focus();
                      }}
                      aria-label="Limpiar busqueda"
                      className="hub-cream-clear-btn flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#57534E] hover:bg-stone-200/60 hover:text-[#1C1917] transition-colors duration-150"
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  )}
                  {visualSearchEnabled && (
                    <VisualSearchTrigger
                      commerceId={commerceId}
                      provider={activeCatalogProvider || 'ecometri'}
                      onStateChange={(next) => {
                        setSearchQuery('');
                        setVisualState(next);
                      }}
                    />
                  )}
                </div>
              </div>
            </search>

            {/* ── VISUAL SEARCH PANEL (inline inside cream card) ── */}
            {visualSearchEnabled && visualState.status !== 'idle' && (
              <VisualSearchPanel
                commerceId={commerceId}
                provider={activeCatalogProvider || 'ecometri'}
                waChats={allWaChats}
                state={visualState}
                onSelectChip={(chip) => {
                  setVisualState(IDLE_VISUAL_STATE);
                  setSearchQuery(chip);
                }}
                onClear={() => setVisualState(IDLE_VISUAL_STATE)}
              />
            )}

            {/* ── LIVE CATALOG SEARCH (inline inside cream card) ── */}
            {catalogSearchEnabled && activeCatalogProvider && (
              <EcometriResults
                commerceId={commerceId}
                searchQuery={searchQuery}
                provider={activeCatalogProvider}
                waChats={allWaChats}
              />
            )}
          </div>

          {/* ── ATTACHED BOTTOM TRAY: SINGLE-LINK STORE REDIRECT CTA ── */}
          {showCatalogButton && (() => {
            const btnUrl = formatUrl(data?.catalogButtonUrl || `/${commerceId}/catalogo`);
            const isExt = /^https?:\/\//i.test(btnUrl);
            const trayTitle =
              data?.catalogButtonText ||
              (data?.businessType === 'restaurante'
                ? 'Prefieres ver todo el menu?'
                : 'Prefieres mirar todo el catalogo?');
            const traySubtitle =
              data?.businessType === 'restaurante'
                ? 'Abrir carta completa y pedidos'
                : 'Abrir tienda completa y precios';
            const trayContent = (
              <>
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    aria-hidden="true"
                    className="hub-tray-badge w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                  >
                    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                      <line x1="3" y1="6" x2="21" y2="6" />
                      <path d="M16 10a4 4 0 0 1-8 0" />
                    </svg>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-[13px] font-bold text-[#FAF7F2] leading-snug break-words">
                      {trayTitle}
                    </span>
                    <span className="hub-tray-subtitle text-[11px] font-medium leading-snug mt-0.5">
                      {traySubtitle}
                    </span>
                  </div>
                </div>
                <span className="hub-tray-pill inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold shrink-0">
                  <span>Abrir</span>
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </span>
              </>
            );

            return isExt ? (
              <a
                href={btnUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hub-catalog-tray w-full min-h-[56px] px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer"
              >
                {trayContent}
              </a>
            ) : (
              <Link
                href={btnUrl}
                className="hub-catalog-tray w-full min-h-[56px] px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer"
              >
                {trayContent}
              </Link>
            );
          })()}
        </div>

        <HubSocialRow data={{ socialLinks: socials }} />
        <HubNewsRail data={{ channels }} renderApi={RENDER_API} />
        <HubAdvisors data={{ waChats }} renderApi={RENDER_API} />
        <HubLinks data={{ webLinks }} forceExpand={Boolean(searchQuery)} />

        {Array.isArray(promos) && promos.length > 0 && (
          <div className="w-full flex flex-col gap-3">
            {promos.map((promoId: string, idx: number) => {
              if (failedPromos[idx]) return null;
              return (
                <div
                  key={`${promoId}-${idx}`}
                  className="hub-section w-full overflow-hidden"
                >
                  <div className="w-full aspect-square overflow-hidden rounded-xl">
                    <img
                      src={`${RENDER_API}/api/avatar/${encodeURIComponent(promoId)}`}
                      alt={`Promocion ${idx + 1}`}
                      width={448}
                      height={448}
                      className="w-full h-full object-cover"
                      onError={() => setFailedPromos((p) => ({ ...p, [idx]: true }))}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <HubLocation data={{ location: resolvedLocation }} />
      </div>
    </main>
  );
}
