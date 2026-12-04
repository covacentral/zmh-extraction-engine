import { toClientCatalogConfig } from '../catalog/resolve';
import type { ClientCatalogConfig, CommerceDoc } from '../catalog/types';
import type { EcometriClientConfig, EcometriConfig } from '../ecometri/types';
import { toClientEcometriConfig } from '../ecometri/normalize';
import { parseWhatsappJid } from '../security';
import { PRIMARY_COMMERCE_ID } from './tenant';

export interface PublicHubButton {
  name: string;
  role: string;
  type: string;
  url: string;
  phone: string;
  scrapedImage: string | null;
}

export interface PublicHubLocation {
  address: string;
  label: string;
  lat: number | null;
  lng: number | null;
  mapUrl?: string;
}

export interface PublicEcometriFlag {
  enabled: boolean;
  visualSearchEnabled: boolean;
}

export interface PublicHubData {
  id: string;
  businessName: string;
  description: string;
  city: string;
  category: string;
  businessType: string;
  themeHex: string;
  avatarJid: string;
  logoJid?: string;
  buttons: PublicHubButton[];
  waChats: PublicHubButton[];
  socialLinks: PublicHubButton[];
  channels: PublicHubButton[];
  webLinks: PublicHubButton[];
  promos: string[];
  location: PublicHubLocation | null;
  catalog: ClientCatalogConfig | null;
  ecometri: PublicEcometriFlag | null;
  visualSearchEnabled: boolean;
  catalogButtonUrl: string | null;
  catalogButtonText: string | null;
  hideCatalogButton: boolean;
  showCatalogButton: boolean;
}

export const PUBLIC_HUB_ALLOWED_KEYS: ReadonlySet<string> = new Set([
  'id',
  'businessName',
  'description',
  'city',
  'category',
  'businessType',
  'themeHex',
  'avatarJid',
  'logoJid',
  'buttons',
  'waChats',
  'socialLinks',
  'channels',
  'webLinks',
  'promos',
  'location',
  'catalog',
  'ecometri',
  'visualSearchEnabled',
  'catalogButtonUrl',
  'catalogButtonText',
  'hideCatalogButton',
  'showCatalogButton',
  // Nested PublicHubButton keys
  'name',
  'role',
  'type',
  'url',
  'phone',
  'scrapedImage',
  // Nested PublicHubLocation keys
  'address',
  'label',
  'lat',
  'lng',
  'mapUrl',
  // Nested ClientCatalogConfig / PublicEcometriFlag keys
  'provider',
  'enabled',
]);

function cleanPlainString(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function sanitizeThemeHex(raw: unknown): string {
  if (typeof raw !== 'string') return '#4F46E5';
  const trimmed = raw.trim();
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)) {
    return trimmed;
  }
  return '#4F46E5';
}

function sanitizePhone(raw: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 20) return '';
  return digits;
}

const SENSITIVE_QUERY_PARAM_RE = /(?:token|secret|apikey|api_key|key|password|auth|session)/i;

export function sanitizePublicUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return '';

  // Reject dangerous schemes immediately
  if (/^(?:javascript|data|vbscript|file|blob):/i.test(trimmed)) {
    return '';
  }

  if (/^mailto:[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/i.test(trimmed)) {
    return trimmed;
  }

  if (/^tel:\+?\d{6,20}$/i.test(trimmed)) {
    return trimmed;
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    if (parsed.username || parsed.password) {
      return '';
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return '';
    }
    // Strip any query parameter whose key looks like a credential
    const keysToDelete: string[] = [];
    parsed.searchParams.forEach((_, k) => {
      if (SENSITIVE_QUERY_PARAM_RE.test(k)) {
        keysToDelete.push(k);
      }
    });
    for (const k of keysToDelete) {
      parsed.searchParams.delete(k);
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function sanitizeScrapedImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'pps.whatsapp.net' || host === 'mmg.whatsapp.net') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function classifyButtonIntent(btn: PublicHubButton): 'channel' | 'wa_chat' | 'social' | 'web' {
  const type = btn.type.toLowerCase();
  const url = btn.url.toLowerCase();
  if (url.includes('channel/') || type === 'channel') {
    return 'channel';
  }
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

function sanitizeButton(raw: unknown): PublicHubButton | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const name = cleanPlainString(obj.name, 120);
  const role = cleanPlainString(obj.role, 120);
  const type = cleanPlainString(obj.type, 32).toLowerCase();
  const phone = sanitizePhone(obj.phone);
  const url = sanitizePublicUrl(obj.url);
  const scrapedImage = sanitizeScrapedImageUrl(obj.scrapedImage);

  if (!name && !url && !phone) return null;
  if (!url && !phone) return null;

  return {
    name: name || 'Enlace Oficial',
    role,
    type,
    url,
    phone,
    scrapedImage,
  };
}

function parseCoord(raw: unknown, min: number, max: number): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw >= min && raw <= max ? raw : null;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Number(raw.trim());
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
      return parsed;
    }
  }
  return null;
}

function sanitizeLocation(doc: Record<string, unknown>): PublicHubLocation | null {
  const rawLoc =
    doc.location && typeof doc.location === 'object' && !Array.isArray(doc.location)
      ? (doc.location as Record<string, unknown>)
      : {};

  const label = cleanPlainString(
    rawLoc.label ?? doc.address ?? doc.nomenclatura ?? doc.direccion,
    240
  );
  const lat = parseCoord(rawLoc.lat ?? doc.lat, -90, 90);
  const lng = parseCoord(rawLoc.lng ?? doc.lng, -180, 180);

  if (!label && (lat === null || lng === null)) {
    return null;
  }

  const query = lat !== null && lng !== null ? `${lat},${lng}` : encodeURIComponent(label);
  const mapUrl = `https://maps.google.com/maps?q=${query}`;

  return {
    address: label,
    label,
    lat,
    lng,
    mapUrl,
  };
}

function sanitizePromos(doc: Record<string, unknown>): string[] {
  const result: string[] = [];
  if (Array.isArray(doc.promos)) {
    for (const item of doc.promos) {
      const valid = typeof item === 'string' ? parseWhatsappJid(item) : null;
      if (valid) result.push(valid);
      if (result.length >= 10) break;
    }
  }
  if (result.length === 0 && typeof doc.promoJid === 'string') {
    const fallback = parseWhatsappJid(doc.promoJid);
    if (fallback) result.push(fallback);
  }
  return result;
}

export interface ToPublicHubOptions {
  id?: string;
  enhancedButtons?: unknown[];
  catalog?: ClientCatalogConfig | null;
  ecometriClient?: EcometriClientConfig | null;
}

/**
 * Strict allowlist projector for public RSC payloads (D3).
 * Builds a brand-new object field-by-field; object spread (`...doc`) is strictly forbidden.
 * Unknown or internal keys (`surtio.baseUrl`, `storeId`, tokens, secrets) never cross into RSC.
 */
export function toPublicHubData(
  rawDoc: CommerceDoc | Record<string, unknown> | null | undefined,
  opts: ToPublicHubOptions = {}
): PublicHubData {
  const doc: Record<string, unknown> =
    rawDoc && typeof rawDoc === 'object' && !Array.isArray(rawDoc)
      ? (rawDoc as Record<string, unknown>)
      : {};

  const id = cleanPlainString(opts.id, 80) || PRIMARY_COMMERCE_ID;
  const businessName = cleanPlainString(doc.businessName, 140) || 'BODEGA MAYORISTA MONTERIA';
  const city = cleanPlainString(doc.city, 80);
  const category = cleanPlainString(doc.category, 80);
  const businessType = cleanPlainString(doc.businessType, 60);
  const rawDescription = cleanPlainString(doc.description, 240);
  const description =
    rawDescription ||
    (city
      ? `${businessName} - ${city}. Canales oficiales, asesores y catalogo mayorista.`
      : `${businessName}. Canales oficiales, asesores y catalogo mayorista.`);

  const themeHex = sanitizeThemeHex(doc.themeHex);
  const avatarJid =
    typeof doc.avatarJid === 'string' ? parseWhatsappJid(doc.avatarJid.trim()) || '' : '';

  const rawButtons = Array.isArray(opts.enhancedButtons)
    ? opts.enhancedButtons
    : Array.isArray(doc.buttons)
      ? doc.buttons
      : [];

  const buttons: PublicHubButton[] = [];
  for (const b of rawButtons) {
    const cleanBtn = sanitizeButton(b);
    if (cleanBtn) {
      buttons.push(cleanBtn);
      if (buttons.length >= 60) break;
    }
  }

  const channels: PublicHubButton[] = [];
  const waChats: PublicHubButton[] = [];
  const socialLinks: PublicHubButton[] = [];
  const webLinks: PublicHubButton[] = [];

  for (const btn of buttons) {
    const intent = classifyButtonIntent(btn);
    if (intent === 'channel') channels.push(btn);
    else if (intent === 'wa_chat') waChats.push(btn);
    else if (intent === 'social') socialLinks.push(btn);
    else webLinks.push(btn);
  }

  const promos = sanitizePromos(doc);
  const location = sanitizeLocation(doc);
  const catalog =
    opts.catalog !== undefined ? opts.catalog : toClientCatalogConfig(doc as CommerceDoc);

  const resolvedEcometri =
    opts.ecometriClient !== undefined
      ? opts.ecometriClient
      : toClientEcometriConfig(doc.ecometri as EcometriConfig | undefined);

  const ecometri: PublicEcometriFlag | null = resolvedEcometri
    ? {
        enabled: resolvedEcometri.enabled === true,
        visualSearchEnabled: resolvedEcometri.visualSearchEnabled === true,
      }
    : null;

  const visualSearchEnabled = Boolean(
    catalog ? catalog.visualSearchEnabled : ecometri?.enabled && ecometri?.visualSearchEnabled
  );

  const rawCatalogUrl = sanitizePublicUrl(doc.catalogButtonUrl);
  const catalogButtonUrl = rawCatalogUrl ? rawCatalogUrl : null;
  const rawCatalogText = cleanPlainString(doc.catalogButtonText, 80);
  const catalogButtonText = rawCatalogText ? rawCatalogText : null;
  const hideCatalogButton = doc.hideCatalogButton === true;
  const showCatalogButton = doc.showCatalogButton !== false && !hideCatalogButton;

  const result: PublicHubData = {
    id,
    businessName,
    description,
    city,
    category,
    businessType,
    themeHex,
    avatarJid,
    buttons,
    waChats,
    socialLinks,
    channels,
    webLinks,
    promos,
    location,
    catalog,
    ecometri,
    visualSearchEnabled,
    catalogButtonUrl,
    catalogButtonText,
    hideCatalogButton,
    showCatalogButton,
  };

  if (avatarJid) {
    result.logoJid = avatarJid;
  }

  return result;
}
