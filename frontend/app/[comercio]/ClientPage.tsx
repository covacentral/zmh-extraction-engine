'use client';
import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import Link from 'next/link';
import dynamic from 'next/dynamic';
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

/* ─── Icons ──────────────────────────────────────────────────────────── */
const WhatsappIcon = ({ size = 20 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} className="fill-green-500 shrink-0">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.888-.788-1.489-1.761-1.662-2.062-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.82 9.82 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z"/>
  </svg>
);

const InstagramIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="stroke-pink-500"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line></svg>
);
const TiktokIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="stroke-zinc-200"><path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5"></path></svg>
);
const FacebookIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="stroke-blue-500"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"></path></svg>
);
const PinterestIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" className="fill-red-500"><path d="M12.017 0C5.396 0 .029 5.367.029 11.987c0 5.079 3.158 9.417 7.618 11.162-.105-.949-.199-2.403.041-3.439.219-.937 1.406-5.957 1.406-5.957s-.359-.72-.359-1.781c0-1.663.967-2.911 2.168-2.911 1.024 0 1.518.769 1.518 1.688 0 1.029-.653 2.567-.992 3.992-.285 1.193.6 2.165 1.775 2.165 2.128 0 3.768-2.245 3.768-5.487 0-2.861-2.063-4.869-5.008-4.869-3.41 0-5.409 2.562-5.409 5.199 0 1.033.394 2.143.889 2.741.099.12.112.225.085.345-.09.375-.293 1.199-.334 1.363-.053.225-.172.271-.401.165-1.495-.69-2.433-2.878-2.433-4.646 0-3.776 2.748-7.252 7.951-7.252 4.195 0 7.453 2.99 7.453 6.98 0 4.175-2.631 7.533-6.284 7.533-1.228 0-2.384-.638-2.778-1.39l-.759 2.894c-.274 1.045-1.018 2.348-1.519 3.143 1.196.368 2.457.567 3.764.567 6.621 0 11.988-5.368 11.988-11.988C24 5.367 18.638 0 12.017 0z"/></svg>
);
const YoutubeIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="stroke-red-500"><path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"></path><polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02"></polygon></svg>
);
const TwitterIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="stroke-sky-400"><path d="M23 3a10.9 10.9 0 0 1-3.14 1.53 4.48 4.48 0 0 0-7.86 3v1A10.66 10.66 0 0 1 3 4s-4 9 5 13a11.64 11.64 0 0 1-7 2c9 5 20 0 20-11.5a4.5 4.5 0 0 0-.08-.83A7.72 7.72 0 0 0 23 3z"></path></svg>
);
const GlobeIcon = ({ size = 18 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="stroke-indigo-400"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>
);
const ChevronRightIcon = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
);
const ChevronDownIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
);
const MessageCircleIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>
);
const SearchIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" className="text-[#57534E] shrink-0"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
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
const VerifiedIcon = () => (
  <svg viewBox="0 0 24 24" width="13" height="13" className="fill-green-400 shrink-0"><path d="M23 12l-2.44-2.79.34-3.69-3.61-.82-1.89-3.2L12 2.96 8.6 1.5 6.71 4.7l-3.61.81.34 3.7L1 12l2.44 2.79-.34 3.7 3.61.82 1.89 3.2 3.4-1.47 3.4 1.46 1.89-3.19 3.61-.82-.34-3.69L23 12zm-12.91 4.72l-3.8-3.81 1.48-1.48 2.32 2.33 5.85-5.87 1.48 1.48-7.33 7.35z"/></svg>
);

/* ─── URL Sanitizer ──────────────────────────────────────────────────── */
const formatUrl = (rawUrl: string, phone?: string): string => {
  if (!rawUrl && phone) return `https://wa.me/${phone.replace(/\D/g, '')}`;
  if (!rawUrl) return '#';
  const url = rawUrl.trim();
  if (!url) return '#';
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url) || /^tel:/i.test(url)) return url;
  return `https://${url}`;
};

/* ─── Section Label ──────────────────────────────────────────────────── */
const SectionLabel = ({
  label,
  showToggle,
  expanded,
  count,
  onToggle,
}: {
  label: string;
  showToggle: boolean;
  expanded: boolean;
  count: number;
  onToggle: () => void;
}) => (
  <div className="w-full flex items-center justify-between px-1 mb-2">
    <h2 className="text-[10px] font-bold text-white/40 uppercase tracking-widest">{label}</h2>
    {showToggle && (
      <button
        onClick={onToggle}
        className="flex items-center gap-1 text-[10px] font-bold text-white/50 hover:text-white transition-colors"
      >
        <span>{expanded ? 'Colapsar' : `Ver todos (${count})`}</span>
        <div className={`transition-transform duration-300 ${expanded ? 'rotate-180' : ''}`}>
          <ChevronDownIcon />
        </div>
      </button>
    )}
  </div>
);

/* ─── Main Component ─────────────────────────────────────────────────── */
export default function ClientPage({ commerceId, data, themeHex, RENDER_API = '' }: any) {
  let { businessName, avatarJid, promoJid, buttons = [], promos = [] } = data;

  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [activeContactTab, setActiveContactTab] = useState<string>('all');
  const [visualState, setVisualState] = useState<VisualSearchUiState>(IDLE_VISUAL_STATE);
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

  /* Network spec resolver */
  const getSpecs = (btn: any) => {
    const type = (btn.type || '').toLowerCase();
    const url = btn.url || '';
    const isChannel = url.includes('channel/') || type === 'channel';

    let linkIntent: 'channel' | 'wa_chat' | 'social' | 'web' = 'web';
    let Icon: () => JSX.Element = () => <GlobeIcon />;
    let networkType = type;

    if (isChannel) { linkIntent = 'channel'; Icon = () => <WhatsappIcon />; }
    else if (type === 'whatsapp' || url.includes('wa.me') || url.includes('api.whatsapp.com') || btn.phone) {
      linkIntent = 'wa_chat'; Icon = () => <WhatsappIcon />;
    }
    else if (type === 'instagram') { linkIntent = 'social'; Icon = InstagramIcon; }
    else if (type === 'tiktok') { linkIntent = 'social'; Icon = TiktokIcon; }
    else if (type === 'facebook') { linkIntent = 'social'; Icon = FacebookIcon; }
    else if (type === 'pinterest') { linkIntent = 'social'; Icon = PinterestIcon; }
    else if (type === 'youtube') { linkIntent = 'social'; Icon = YoutubeIcon; }
    else if (type === 'twitter' || type === 'x') { linkIntent = 'social'; Icon = TwitterIcon; }

    /* Resolve WhatsApp avatar */
    let avatarUrl = btn.scrapedImage || '';
    let hasAvatar = false;
    if (linkIntent === 'channel' || linkIntent === 'wa_chat') {
      let waId = btn.phone || '';
      if (!waId) {
        if (url.includes('channel/')) waId = url.split('channel/')[1]?.split('/')[0]?.split('?')[0] || '';
        else if (url.includes('wa.me/')) waId = url.split('wa.me/')[1]?.split('/')[0]?.split('?')[0] || '';
        else {
          try {
            const u = new URL(url.startsWith('http') ? url : `https://${url}`);
            waId = u.searchParams.get('phone') || '';
          } catch { const m = url.match(/[?&]phone=([^&#\s]+)/); if (m) waId = m[1]; }
        }
      }
      waId = waId.replace(/[+\s\-()]/g, '');
      const isValidWaJid = /^\d{6,20}(?:@(?:s\.whatsapp\.net|g\.us|newsletter))?$/.test(waId);
      avatarUrl = btn.scrapedImage || (isValidWaJid ? `${RENDER_API}/api/avatar/${encodeURIComponent(waId)}` : '');
      hasAvatar = Boolean(avatarUrl);
    }

    return { Icon, avatarUrl, hasAvatar, linkIntent, networkType };
  };

  /* Filter by search */
  const filtered = buttons.filter((b: any) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (b.name || '').toLowerCase().includes(q) || (b.role || '').toLowerCase().includes(q);
  });

  const allWaChats = Array.isArray(data?.waChats)
    ? data.waChats
    : buttons.filter((b: any) => getSpecs(b).linkIntent === 'wa_chat');

  const channels  = filtered.filter((b: any) => getSpecs(b).linkIntent === 'channel');
  const waChats   = filtered.filter((b: any) => getSpecs(b).linkIntent === 'wa_chat');
  const socials   = filtered.filter((b: any) => getSpecs(b).linkIntent === 'social');
  const webLinks  = filtered.filter((b: any) => getSpecs(b).linkIntent === 'web');

  const toggle = (key: string) => setExpanded(p => ({ ...p, [key]: !p[key] }));

  /* Contact rows accordion thresholds */
  const WA_SHOW = 4;
  const WEB_SHOW = 4;

  const safeBrandHex = resolveSafeBrandAccent(themeHex);

  return (
    <main
      className="flex flex-col items-center px-3.5 py-6 min-h-screen w-full relative bg-black font-sans pb-28 overflow-x-hidden"
      style={{ '--theme': themeHex, '--brand-safe': safeBrandHex } as any}
    >
      {/* Subtle ambient top tone */}
      <div
        className="absolute top-0 left-1/2 -translate-x-1/2 w-[140%] h-64 opacity-10 blur-[120px] pointer-events-none z-0"
        style={{ backgroundColor: 'var(--theme)' }}
      />

      <div className="w-full max-w-md flex flex-col items-center gap-5 z-10">

        {/* ── HEADER: horizontal glass card ── */}
        <div className="w-full flex items-center gap-3.5 mt-2 p-3.5 rounded-2xl bg-white/[0.05] backdrop-blur-xl border border-white/[0.08] shadow-[0_4px_24px_rgba(0,0,0,0.4)]">
          {/* Avatar */}
          <div className="relative shrink-0">
            <div className="absolute -inset-1 rounded-full blur-lg opacity-50 pointer-events-none" style={{ backgroundColor: 'var(--theme)' }} />
            <div className="relative w-14 h-14 rounded-full overflow-hidden border-2 border-white/20 shadow-xl bg-zinc-950 z-10">
              <img
                src={
                  avatarJid
                    ? `${RENDER_API}/api/avatar/${encodeURIComponent(avatarJid)}`
                    : `https://ui-avatars.com/api/?name=${encodeURIComponent(businessName || 'BMM')}&background=000&color=fff`
                }
                alt={businessName}
                className="w-full h-full object-cover"
                onError={(e) => { e.currentTarget.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(businessName)}&background=000&color=fff`; }}
              />
            </div>
          </div>
          {/* Business info */}
          <div className="flex flex-col min-w-0 flex-1">
            <h1 className="text-base font-black text-white leading-tight break-words">{businessName}</h1>
            {(data?.city || data?.category || data?.businessType) && (
              <span className="text-[11px] text-white/50 mt-0.5 leading-tight">
                {data?.city || data?.category || data?.businessType}
              </span>
            )}
          </div>
          {/* Theme accent dot */}
          <div className="w-2.5 h-2.5 rounded-full shrink-0 opacity-80" style={{ backgroundColor: 'var(--theme)' }} />
        </div>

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

        {/* ══════════════════════════════════════════════════════════════════
            MODULE 0 — SOCIAL MEDIA: 4-COLUMN BRAND GRID (top placement)
        ══════════════════════════════════════════════════════════════════ */}
        {socials.length > 0 && (
          <div className="w-full flex flex-col">
            <SectionLabel label="Redes Sociales" showToggle={false} expanded={true} count={0} onToggle={() => {}} />
            <div className="grid grid-cols-4 gap-2 w-full">
              {socials.map((btn: any, i: number) => {
                const { Icon, networkType } = getSpecs(btn);
                const href = formatUrl(btn.url, btn.phone);
                let border = 'border-white/10 hover:border-white/20 bg-white/[0.04]';
                if (networkType === 'instagram') border = 'border-pink-500/30 hover:border-pink-500/60 bg-gradient-to-br from-purple-950/30 via-pink-950/20 to-transparent';
                else if (networkType === 'tiktok') border = 'border-zinc-600/50 hover:border-zinc-400/50 bg-white/[0.03]';
                else if (networkType === 'facebook') border = 'border-blue-500/30 hover:border-blue-500/60 bg-blue-950/20';
                else if (networkType === 'youtube') border = 'border-red-500/30 hover:border-red-500/60 bg-red-950/20';
                else if (networkType === 'twitter' || networkType === 'x') border = 'border-sky-500/30 hover:border-sky-500/60 bg-sky-950/20';
                else if (networkType === 'pinterest') border = 'border-red-600/30 hover:border-red-600/60 bg-red-950/20';
                return (
                  <motion.a
                    key={i}
                    initial={{ opacity: 0, scale: 0.88 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: i * 0.03 }}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex flex-col items-center justify-center gap-1.5 py-3 px-1 rounded-2xl backdrop-blur border transition-all group hover:scale-[1.04] active:scale-[0.96] text-center ${border}`}
                  >
                    <div className="w-8 h-8 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center group-hover:scale-105 transition-transform">
                      <Icon />
                    </div>
                    <span className="text-[10px] font-bold text-white/80 group-hover:text-white transition-colors leading-tight line-clamp-1 w-full px-0.5">
                      {btn.name}
                    </span>
                  </motion.a>
                );
              })}
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════════════════════
            MODULE 1 — CHANNELS: HORIZONTAL STORY CAROUSEL (no vertical list)
        ══════════════════════════════════════════════════════════════════ */}
        {channels.length > 0 && (
          <div className="w-full flex flex-col">
            <div className="flex items-center justify-between px-1 mb-2.5">
              <h2 className="text-[10px] font-bold text-white/40 uppercase tracking-widest">Canales de Novedades</h2>
              <span className="text-[10px] text-white/30 font-medium">Desliza →</span>
            </div>

            {/* Full-width carousel breaking out of max-w-md so the next card peeks at screen edge */}
            <div
              className="w-screen -mx-3.5 overflow-x-auto"
              style={{ scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' } as any}
            >
              <div className="flex gap-3 px-3.5 py-2">
                {channels.map((btn: any, i: number) => {
                  const { avatarUrl, hasAvatar } = getSpecs(btn);
                  const href = formatUrl(btn.url, btn.phone);
                  return (
                    <motion.a
                      key={i}
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: i * 0.05 }}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex flex-col items-center w-[76px] shrink-0 group"
                    >
                      {/* Badge at top — fixed position, not pushed by name length */}
                      <span className="text-[9px] uppercase tracking-widest font-bold text-green-400 bg-green-500/15 border border-green-500/30 px-2 py-0.5 rounded-full mb-2">
                        Canal
                      </span>

                      {/* Circular avatar with green ring */}
                      <div className="relative mb-2">
                        <div className="absolute -inset-[3px] rounded-full bg-gradient-to-br from-green-400 via-green-500 to-green-700 opacity-80 group-hover:opacity-100 transition-opacity" />
                        <div className="relative w-[60px] h-[60px] rounded-full overflow-hidden bg-zinc-900 border-2 border-black">
                          {hasAvatar ? (
                            <img
                              src={avatarUrl}
                              alt={btn.name}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              onError={(e) => { e.currentTarget.style.display = 'none'; }}
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-green-950">
                              <WhatsappIcon size={24} />
                            </div>
                          )}
                        </div>
                        {/* Verified checkmark */}
                        <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-green-500 border-2 border-black flex items-center justify-center">
                          <svg viewBox="0 0 24 24" width="10" height="10" className="fill-black"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z"/></svg>
                        </div>
                      </div>

                      {/* Name — 2 lines max, centered */}
                      <span className="text-[11px] font-semibold text-white text-center line-clamp-2 w-full leading-tight">
                        {btn.name}
                      </span>
                    </motion.a>
                  );
                })}
                {/* Trailing spacer so last card doesn't sit flush against edge */}
                <div className="w-3.5 shrink-0" />
              </div>
            </div>
          </div>
        )}


        {/* ══════════════════════════════════════════════════════════════════
            MODULE 2 — DIRECT CONTACTS: CATEGORY TABS + VERTICAL SCROLL CAROUSEL
        ══════════════════════════════════════════════════════════════════ */}
        {waChats.length > 0 && (() => {
          const allRoles: string[] = waChats.map((b: any) => (b.role || '').trim()).filter(Boolean);
          const uniqueRoles: string[] = Array.from(new Set<string>(allRoles));
          const hasTabs = uniqueRoles.length > 1;
          const visibleContacts = activeContactTab === 'all'
            ? waChats
            : waChats.filter((b: any) => (b.role || '').trim() === activeContactTab);
          return (
            <div className="w-full flex flex-col gap-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-[10px] font-bold text-white/40 uppercase tracking-widest">Atencion Directa &amp; Asesores</h2>
                {visibleContacts.length > 2 && <span className="text-[10px] text-white/30 font-medium">Desplaza</span>}
              </div>

              {hasTabs && (
                <div className="w-full overflow-x-auto" style={{ scrollbarWidth: 'none' } as any}>
                  <div className="flex gap-1.5 pb-0.5">
                    <button
                      onClick={() => setActiveContactTab('all')}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold uppercase tracking-wide transition-all ${activeContactTab === 'all' ? 'bg-green-500 text-black shadow-[0_0_12px_rgba(34,197,94,0.4)]' : 'bg-white/[0.06] text-white/60 hover:bg-white/10 border border-white/10'}`}
                    >
                      Todos ({waChats.length})
                    </button>
                    {uniqueRoles.map((role: string) => (
                      <button
                        key={role}
                        onClick={() => setActiveContactTab(role)}
                        className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold uppercase tracking-wide transition-all ${activeContactTab === role ? 'bg-green-500 text-black shadow-[0_0_12px_rgba(34,197,94,0.4)]' : 'bg-white/[0.06] text-white/60 hover:bg-white/10 border border-white/10'}`}
                      >
                        {role} ({waChats.filter((b: any) => (b.role || '').trim() === role).length})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div
                className="w-full flex flex-col gap-2.5 overflow-y-auto"
                style={{ maxHeight: '315px', scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' } as any}
              >
                {visibleContacts.map((btn: any, i: number) => {
                  const { avatarUrl, hasAvatar } = getSpecs(btn);
                  const href = formatUrl(btn.url, btn.phone);
                  return (
                    <a key={i} href={href} target="_blank" rel="noopener noreferrer"
                      className="w-full flex items-center gap-3 p-3.5 rounded-2xl bg-zinc-900/80 backdrop-blur border border-green-500/20 hover:border-green-500/50 transition-all group hover:scale-[1.01] active:scale-[0.99] shrink-0"
                    >
                      <div className="relative shrink-0">
                        <div className="w-12 h-12 rounded-full overflow-hidden bg-zinc-800 border-2 border-green-500/30">
                          {hasAvatar
                            ? <img src={avatarUrl} alt={btn.name} className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                            : <div className="w-full h-full flex items-center justify-center bg-green-950"><WhatsappIcon size={20} /></div>}
                        </div>
                        <div className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-green-500 rounded-full border-2 border-black" />
                      </div>
                      <div className="flex flex-col flex-1 min-w-0">
                        <span className="text-sm font-bold text-white group-hover:text-green-300 transition-colors leading-snug break-words">{btn.name}</span>
                        <span className="text-xs text-white/55 mt-0.5 leading-snug break-words">{btn.role || 'Chat Directo de WhatsApp'}</span>
                      </div>
                      <div className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-full bg-green-500/20 group-hover:bg-green-500 text-green-400 group-hover:text-black border border-green-500/40 text-[11px] font-bold uppercase tracking-wide transition-all">
                        <MessageCircleIcon /><span>Escribir</span>
                      </div>
                    </a>
                  );
                })}
                {visibleContacts.length > 2 && (
                  <div className="sticky bottom-0 h-8 bg-gradient-to-t from-black to-transparent pointer-events-none -mt-8" />
                )}
              </div>
            </div>
          );
        })()}



        {/* ══════════════════════════════════════════════════════════════════
            MODULE 4 — WEB LINKS: 2-COLUMN GRID WITH FULL TEXT
        ══════════════════════════════════════════════════════════════════ */}
        {webLinks.length > 0 && (() => {
          const isExpanded = Boolean(expanded['web']) || Boolean(searchQuery);
          const show = isExpanded ? webLinks : webLinks.slice(0, WEB_SHOW);
          const needToggle = webLinks.length > WEB_SHOW;
          return (
            <div className="w-full flex flex-col">
              <SectionLabel label="Sitios & Navegacion Web" showToggle={needToggle && !searchQuery} expanded={isExpanded} count={webLinks.length} onToggle={() => toggle('web')} />
              <div className="grid grid-cols-2 gap-2.5 w-full">
                {show.map((btn: any, i: number) => {
                  const href = formatUrl(btn.url, btn.phone);
                  return (
                    <motion.a
                      key={i}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.04 }}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex flex-col gap-2 p-3.5 rounded-2xl bg-zinc-900/80 backdrop-blur border border-indigo-500/20 hover:border-indigo-500/50 transition-all group hover:scale-[1.02] active:scale-[0.98]"
                    >
                      <div className="flex items-center justify-between w-full">
                        <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-center group-hover:scale-105 transition-transform">
                          <GlobeIcon size={17} />
                        </div>
                        <span className="text-[9px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                          Web
                        </span>
                      </div>
                      {/* Name and role — NOT truncated; wraps naturally */}
                      <div className="flex flex-col gap-0.5">
                        <span className="text-sm font-bold text-white group-hover:text-indigo-200 transition-colors leading-snug break-words">
                          {btn.name}
                        </span>
                        <span className="text-[11px] text-white/50 leading-snug break-words">
                          {btn.role || 'Pagina Web Externa'}
                        </span>
                      </div>
                    </motion.a>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* ── PROMOS ── */}
        {promos.length > 0 && (
          <div className="w-full flex flex-col gap-3 mt-1">
            {promos.map((promoId: string, idx: number) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 + idx * 0.1 }}
                className="w-full aspect-square rounded-3xl overflow-hidden shadow-2xl ring-1 ring-white/10"
              >
                <img
                  src={`${RENDER_API}/api/avatar/${promoId}?t=${Date.now()}`}
                  alt={`Promo ${idx + 1}`}
                  className="w-full h-full object-cover"
                  onError={(e) => { e.currentTarget.src = 'https://ui-avatars.com/api/?name=PROMO&background=18181b&color=fff&size=500'; }}
                />
              </motion.div>
            ))}
          </div>
        )}

        {/* ── LOCATION MAP CARD ── */}
        {(data?.location?.label || data?.address || data?.nomenclatura || data?.direccion) && (() => {
          // New format: data.location = { label, lat, lng }
          // Old flat fields: data.address / data.lat / data.lng (backward compat)
          const loc = (data?.location && typeof data.location === 'object') ? data.location : {};
          const displayLabel: string = loc.label || data?.address || data?.nomenclatura || data?.direccion || '';
          
          const lat: number | undefined = loc.lat ?? data?.lat;
          const lng: number | undefined = loc.lng ?? data?.lng;
          const coordsString: string = loc.coordinates || data?.coordinates || '';

          let mapsQuery: string;
          if (lat && lng) {
            mapsQuery = `${lat},${lng}`;
          } else if (coordsString) {
            mapsQuery = coordsString;
          } else {
            mapsQuery = encodeURIComponent(displayLabel);
          }

          const embedUrl = `https://maps.google.com/maps?q=${mapsQuery}&z=16&ie=UTF8&iwloc=&output=embed`;
          const mapsLink = `https://maps.google.com/maps?q=${mapsQuery}`;

          return (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 }}
              className="w-full rounded-2xl overflow-hidden bg-gradient-to-b from-zinc-900 to-black border border-red-500/20 shadow-[0_8px_30px_rgba(239,68,68,0.15)] relative"
            >
              <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-red-500/50 to-transparent" />
              
              {/* Header row: nomenclatura label + controls */}
              <div className="flex items-start justify-between gap-3 p-4">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center shrink-0 shadow-[0_0_15px_rgba(239,68,68,0.2)]">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="stroke-red-400">
                      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                      <circle cx="12" cy="10" r="3"></circle>
                    </svg>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-bold text-white leading-snug break-words">{displayLabel}</span>
                    <span className="text-[11px] text-red-400/80 font-medium tracking-wide mt-0.5">Ubicacion Central</span>
                  </div>
                </div>
                <div className="flex items-center shrink-0">
                  <a
                    href={mapsLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] font-bold uppercase tracking-wider px-3 py-2 rounded-xl bg-red-500 text-black hover:bg-red-400 shadow-[0_0_15px_rgba(239,68,68,0.3)] transition-all transform hover:scale-105 active:scale-95"
                  >
                    Abrir App
                  </a>
                </div>
              </div>

              {/* Map iframe — always expanded */}
              <div style={{ overflow: 'hidden' }}>
                <iframe
                  title="Ubicacion"
                  src={embedUrl}
                  width="100%"
                  height="220"
                  style={{ border: 0, display: 'block' }}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
            </motion.div>
          );
        })()}

      </div>
    </main>
  );
}
