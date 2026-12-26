import type { Metadata } from 'next';
import ClientPage from '../../app/[comercio]/ClientPage';
import type { ClientCatalogConfig } from '../catalog/types';
import type { CommerceDocument } from '../commerceResolver';
import type { EcometriClientConfig } from '../ecometri/types';
import { parseWhatsappJid, safeJsonLd } from '../security';
import { buildHubJsonLdObject } from '../seo';
import { toPublicHubData } from './publicHub';
import { CANONICAL_SITE_ORIGIN, PRIMARY_COMMERCE_ID } from './tenant';

const RENDER_API = process.env.NEXT_PUBLIC_RENDER_API || '';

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

function sanitizeChannelButtonsForSsr(rawButtons: unknown): Record<string, unknown>[] {
  if (!Array.isArray(rawButtons)) return [];
  return rawButtons.slice(0, 60).map((rawBtn) => {
    if (!rawBtn || typeof rawBtn !== 'object' || Array.isArray(rawBtn)) {
      return {};
    }
    const btn = rawBtn as Record<string, unknown>;
    return {
      name: btn.name,
      role: btn.role,
      type: btn.type,
      url: btn.url,
      phone: btn.phone,
      scrapedImage: null,
    };
  });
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
  const enhancedButtons = sanitizeChannelButtonsForSsr(data?.buttons);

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
    </>
  );
}
