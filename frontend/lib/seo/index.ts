export type { BridgeProduct, WaChat } from './types';
export { buildWhatsappLink, extractAdvisorPhoneDigits } from './whatsapp';
export {
  buildHubJsonLd,
  buildHubJsonLdObject,
  buildProductJsonLd,
  buildProductJsonLdObject,
} from './jsonLd';
export {
  buildProductMetaDescription,
  loadBridgeProduct,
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
