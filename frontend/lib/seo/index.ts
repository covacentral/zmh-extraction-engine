export type { BridgeProduct, FeaturedBridgeLink, WaChat } from './types';
export { buildWhatsappLink, extractAdvisorPhoneDigits } from './whatsapp';
export {
  buildHubJsonLd,
  buildHubJsonLdObject,
  buildProductJsonLd,
  buildProductJsonLdObject,
} from './jsonLd';
export {
  buildProductMetaDescription,
  DEFAULT_FEATURED_PRODUCTS_LIMIT,
  loadBridgeProduct,
  loadFeaturedBridgeLinks,
  MAX_META_DESCRIPTION_CHARS,
  type LoadBridgeProductDeps,
} from './bridgeProduct';
export {
  buildRobotsConfig,
  buildSitemapEntries,
  MAX_SITEMAP_URLS,
  type BuildSitemapDeps,
  type SitemapEntry,
} from './sitemapBuilder';
