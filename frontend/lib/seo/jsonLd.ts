import type { PublicHubData } from '../commerce/publicHub';
import { CANONICAL_SITE_ORIGIN } from '../commerce/tenant';
import { safeJsonLd } from '../security';
import type { BridgeProduct } from './types';
import { extractAdvisorPhoneDigits } from './whatsapp';

export function buildHubJsonLdObject(hub: PublicHubData): Record<string, unknown> {
  const storeNode: Record<string, unknown> = {
    '@type': 'WholesaleStore',
    '@id': `${CANONICAL_SITE_ORIGIN}/#store`,
    name: hub.businessName,
    description: hub.description,
    url: CANONICAL_SITE_ORIGIN,
  };

  if (hub.avatarJid) {
    storeNode.image = `${CANONICAL_SITE_ORIGIN}/api/avatar/${encodeURIComponent(hub.avatarJid)}`;
  }

  const firstWaPhone =
    hub.waChats.length > 0 ? extractAdvisorPhoneDigits(hub.waChats[0]) : null;
  if (firstWaPhone) {
    storeNode.telephone = `+${firstWaPhone}`;
  }

  if (hub.location?.address) {
    storeNode.address = {
      '@type': 'PostalAddress',
      streetAddress: hub.location.address,
      addressLocality: 'Monteria',
      addressRegion: 'Cordoba',
      addressCountry: 'CO',
    };
  }

  if (
    hub.location &&
    typeof hub.location.lat === 'number' &&
    typeof hub.location.lng === 'number'
  ) {
    storeNode.geo = {
      '@type': 'GeoCoordinates',
      latitude: hub.location.lat,
      longitude: hub.location.lng,
    };
  }

  const sameAsSet = new Set<string>();
  for (const group of [hub.socialLinks, hub.channels, hub.webLinks]) {
    for (const item of group) {
      if (item.url && item.url.startsWith('https://')) {
        sameAsSet.add(item.url);
      }
    }
  }
  if (sameAsSet.size > 0) {
    storeNode.sameAs = Array.from(sameAsSet);
  }

  // Per D9: WebSite node omits SearchAction because catalog search is client-side (<search> + /api/surtio-search)
  const webSiteNode: Record<string, unknown> = {
    '@type': 'WebSite',
    '@id': `${CANONICAL_SITE_ORIGIN}/#website`,
    url: CANONICAL_SITE_ORIGIN,
    name: hub.businessName,
    inLanguage: 'es-CO',
  };

  return {
    '@context': 'https://schema.org',
    '@graph': [storeNode, webSiteNode],
  };
}

export function buildHubJsonLd(hub: PublicHubData): string {
  return safeJsonLd(buildHubJsonLdObject(hub));
}

function toSchemaAvailability(
  availability: BridgeProduct['availability']
): string | undefined {
  if (availability === 'InStock') return 'https://schema.org/InStock';
  if (availability === 'OutOfStock') return 'https://schema.org/OutOfStock';
  return undefined;
}

export function buildProductJsonLdObject(
  p: BridgeProduct,
  canonical: string
): Record<string, unknown> {
  const productNode: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.displayTitle,
    url: canonical,
  };

  if (p.description) {
    productNode.description = p.description;
  }
  if (p.sku) {
    productNode.sku = p.sku;
  }
  if (p.modelRef) {
    productNode.mpn = p.modelRef;
  }
  if (p.brand) {
    productNode.brand = {
      '@type': 'Brand',
      name: p.brand,
    };
  }
  if (p.imageUrl) {
    productNode.image = [p.imageUrl];
  }

  const schemaAvail = toSchemaAvailability(p.availability);
  const hasDetal = typeof p.priceCop === 'number' && Number.isFinite(p.priceCop) && p.priceCop > 0;
  const hasWholesale =
    typeof p.wholesalePrice === 'number' &&
    Number.isFinite(p.wholesalePrice) &&
    p.wholesalePrice > 0;

  // D8: If price is null, omit `offers` completely (never emit price: 0)
  if (hasDetal && hasWholesale) {
    const detalPrice = p.priceCop as number;
    const wsPrice = p.wholesalePrice as number;
    const detalOffer: Record<string, unknown> = {
      '@type': 'Offer',
      priceCurrency: 'COP',
      price: detalPrice,
      url: canonical,
    };
    const wsOffer: Record<string, unknown> = {
      '@type': 'Offer',
      priceCurrency: 'COP',
      price: wsPrice,
      url: canonical,
    };
    if (p.wholesaleMin && p.wholesaleMin >= 2) {
      wsOffer.eligibleQuantity = {
        '@type': 'QuantitativeValue',
        minValue: p.wholesaleMin,
      };
    }
    if (schemaAvail) {
      detalOffer.availability = schemaAvail;
      wsOffer.availability = schemaAvail;
    }

    const aggregate: Record<string, unknown> = {
      '@type': 'AggregateOffer',
      priceCurrency: 'COP',
      lowPrice: Math.min(detalPrice, wsPrice),
      highPrice: Math.max(detalPrice, wsPrice),
      offerCount: 2,
      url: canonical,
      offers: [detalOffer, wsOffer],
    };
    if (schemaAvail) {
      aggregate.availability = schemaAvail;
    }
    productNode.offers = aggregate;
  } else if (hasDetal || hasWholesale) {
    const singlePrice = (hasDetal ? p.priceCop : p.wholesalePrice) as number;
    const offer: Record<string, unknown> = {
      '@type': 'Offer',
      priceCurrency: 'COP',
      price: singlePrice,
      url: canonical,
    };
    if (!hasDetal && hasWholesale && p.wholesaleMin && p.wholesaleMin >= 2) {
      offer.eligibleQuantity = {
        '@type': 'QuantitativeValue',
        minValue: p.wholesaleMin,
      };
    }
    if (schemaAvail) {
      offer.availability = schemaAvail;
    }
    productNode.offers = offer;
  }

  return productNode;
}

export function buildProductJsonLd(p: BridgeProduct, canonical: string): string {
  return safeJsonLd(buildProductJsonLdObject(p, canonical));
}
