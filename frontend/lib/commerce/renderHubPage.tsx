import type { Metadata } from 'next';
import ClientPage from '../../app/[comercio]/ClientPage';
import type { ClientCatalogConfig } from '../catalog/types';
import type { CommerceDocument } from '../commerceResolver';
import { formatCop } from '../ecometri/normalize';
import type { EcometriClientConfig } from '../ecometri/types';
import { parseWhatsappJid, safeJsonLd, safeLog } from '../security';
import { buildHubJsonLdObject, loadFeaturedBridgeLinks } from '../seo';
import { toPublicHubData } from './publicHub';
import { CANONICAL_SITE_ORIGIN, PRIMARY_COMMERCE_ID } from './tenant';

const RENDER_API = process.env.NEXT_PUBLIC_RENDER_API || '';
const CHANNEL_PATH_RE = /^\/channel\/([A-Za-z0-9_-]{6,64})\/?$/;

function getVersionToken(seed: string, updatedAt: unknown): string {
  let ts = '';
  if (updatedAt) {
    if (typeof updatedAt === 'number' || typeof updatedAt === 'string') {
      ts = String(updatedAt);
    } else if (typeof (updatedAt as { toMillis?: unknown })?.toMillis === 'function') {
      ts = String((updatedAt as { toMillis: () => number }).toMillis());
    } else if (typeof (updatedAt as { _seconds?: unknown })?._seconds === 'number') {
      ts = String((updatedAt as { _seconds: number })._seconds);
    }
  }
  const raw = `${seed}|${ts}`;
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = ((hash << 5) - hash + raw.charCodeAt(i)) | 0;
  }
  return `b3-${Math.abs(hash).toString(36)}`;
}

export function buildHubIconUrls(
  data: CommerceDocument | null | undefined
): { circleIconUrl: string; rasterIconUrl: string } | null {
  const rawJid = typeof data?.avatarJid === 'string' ? data.avatarJid.trim() : '';
  const validJid = parseWhatsappJid(rawJid);
  if (!validJid) return null;

  const version = getVersionToken(validJid, data?.avatarUpdatedAt || data?.updatedAt);
  const base = `${RENDER_API}/api/avatar/${encodeURIComponent(validJid)}`;
  return {
    circleIconUrl: `${base}?shape=circle&v=${version}`,
    rasterIconUrl: `${base}?v=${version}`,
  };
}

export function buildHubMetadata(
  data: CommerceDocument | null | undefined,
  canonicalUrl: string = CANONICAL_SITE_ORIGIN
): Metadata {
  const hub = toPublicHubData(data, { id: PRIMARY_COMMERCE_ID });
  const icons = buildHubIconUrls(data);

  const meta: Metadata = {
    title: {
      default: `${hub.businessName} | Monteria`,
      template: `%s | ${hub.businessName}`,
    },
    description: hub.description,
    alternates: {
      canonical: canonicalUrl,
    },
    verification: {
      google: '9D1bYHZl_UWGDbE9z1g9qD9RV0yt2-qV4KNPynlDSrs',
    },
    openGraph: {
      type: 'website',
      locale: 'es_CO',
      url: canonicalUrl,
      siteName: hub.businessName,
      title: hub.businessName,
      description: hub.description,
      images: icons ? [{ url: icons.rasterIconUrl, alt: hub.businessName }] : undefined,
    },
    twitter: {
      card: 'summary',
      title: hub.businessName,
      description: hub.description,
      images: icons ? [icons.rasterIconUrl] : undefined,
    },
  };

  if (icons) {
    meta.icons = {
      icon: [{ url: icons.circleIconUrl, type: 'image/svg+xml' }],
      shortcut: [{ url: icons.circleIconUrl, type: 'image/svg+xml' }],
      apple: [{ url: icons.rasterIconUrl }],
    };
  }

  return meta;
}

function normalizeWhatsappChannelUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== 'whatsapp.com' && host !== 'www.whatsapp.com') {
      return null;
    }
    const match = parsed.pathname.match(CHANNEL_PATH_RE);
    if (!match) return null;
    return `https://www.whatsapp.com/channel/${match[1]}`;
  } catch {
    return null;
  }
}

async function scrapeChannelOgImage(channelUrl: string): Promise<string | null> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3_000);
  try {
    const resp = await fetch(channelUrl, {
      redirect: 'error',
      signal: controller.signal,
      next: { revalidate: 3600 },
    } as RequestInit);
    if (!resp.ok) return null;
    const html = (await resp.text()).slice(0, 120_000);
    const imageMatch =
      html.match(/<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i) ||
      html.match(/<meta[^>]*content="([^"]+)"[^>]*property="og:image"/i);
    if (!imageMatch || !imageMatch[1]) return null;

    const candidate = imageMatch[1].replace(/&amp;/g, '&').trim();
    const imgUrl = new URL(candidate);
    const imgHost = imgUrl.hostname.toLowerCase();
    if (
      imgUrl.protocol === 'https:' &&
      !imgUrl.username &&
      !imgUrl.password &&
      !imgUrl.port &&
      (imgHost === 'pps.whatsapp.net' || imgHost === 'mmg.whatsapp.net')
    ) {
      return imgUrl.toString();
    }
    return null;
  } catch (err) {
    safeLog('hub.channelOgImage', err);
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function enhanceChannelButtons(rawButtons: unknown): Promise<Record<string, unknown>[]> {
  if (!Array.isArray(rawButtons)) return [];
  return Promise.all(
    rawButtons.slice(0, 60).map(async (rawBtn) => {
      if (!rawBtn || typeof rawBtn !== 'object' || Array.isArray(rawBtn)) {
        return {};
      }
      const btn = rawBtn as Record<string, unknown>;
      const safeChannelUrl = normalizeWhatsappChannelUrl(btn.url);
      const scrapedImage = safeChannelUrl ? await scrapeChannelOgImage(safeChannelUrl) : null;
      return {
        name: btn.name,
        role: btn.role,
        type: btn.type,
        url: btn.url,
        phone: btn.phone,
        scrapedImage,
      };
    })
  );
}

export interface RenderHubPageOptions {
  commerceId: string;
  data: CommerceDocument;
  catalog?: ClientCatalogConfig | null;
  ecometriClient?: EcometriClientConfig | null;
  surtio?: undefined;
}

export async function renderHubPage({
  commerceId,
  data,
  catalog,
  ecometriClient,
}: RenderHubPageOptions): Promise<JSX.Element> {
  const [enhancedButtons, featuredProducts] = await Promise.all([
    enhanceChannelButtons(data?.buttons),
    loadFeaturedBridgeLinks(),
  ]);

  const publicHub = toPublicHubData(data, {
    id: commerceId,
    enhancedButtons,
    catalog,
    ecometriClient,
  });

  const hubJsonLdObj = buildHubJsonLdObject(publicHub);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(hubJsonLdObj) }}
      />
      <ClientPage
        commerceId={publicHub.id}
        data={publicHub}
        themeHex={publicHub.themeHex}
        RENDER_API={RENDER_API}
      />
      {featuredProducts.length > 0 && (
        <div className="w-full bg-black px-3.5 pt-2 pb-16 flex justify-center relative z-10">
          <nav
            aria-label="Productos destacados"
            className="w-full max-w-md rounded-2xl bg-zinc-950/90 border border-white/[0.08] px-4 py-4 flex flex-col gap-2.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[10px] font-bold uppercase tracking-widest text-white/40">
                Productos destacados del catalogo
              </h2>
              <span className="text-[10px] font-medium text-white/30">
                Referencias mayoristas
              </span>
            </div>
            <ul className="divide-y divide-white/[0.06]">
              {featuredProducts.map((item) => (
                <li key={item.handle}>
                  <a
                    href={`/p/${item.handle}`}
                    className="flex items-baseline justify-between gap-3 py-2 text-xs text-white/75 hover:text-white transition-colors"
                  >
                    <span className="line-clamp-1 font-medium">{item.displayTitle}</span>
                    {item.priceCop !== null && (
                      <span className="shrink-0 font-semibold text-white/55">
                        {formatCop(item.priceCop)}
                      </span>
                    )}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      )}
    </>
  );
}
