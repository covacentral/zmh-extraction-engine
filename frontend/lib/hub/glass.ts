export type AccentKey =
  | 'whatsapp'
  | 'instagram'
  | 'facebook'
  | 'youtube'
  | 'pinterest'
  | 'x'
  | 'tiktok'
  | 'web';

export const ACCENT_TOKEN: Record<AccentKey, `--accent-${AccentKey}`> = {
  whatsapp: '--accent-whatsapp',
  instagram: '--accent-instagram',
  facebook: '--accent-facebook',
  youtube: '--accent-youtube',
  pinterest: '--accent-pinterest',
  x: '--accent-x',
  tiktok: '--accent-tiktok',
  web: '--accent-web',
};

export function accentForNetwork(name: string): AccentKey {
  const raw = (name || '').trim().toLowerCase();
  if (!raw) return 'web';
  if (
    raw === 'whatsapp' ||
    raw === 'wa' ||
    raw === 'wa_chat' ||
    raw === 'channel' ||
    raw.includes('whatsapp') ||
    raw.includes('wa.me')
  ) {
    return 'whatsapp';
  }
  if (raw === 'instagram' || raw === 'ig' || raw.includes('instagram')) {
    return 'instagram';
  }
  if (raw === 'facebook' || raw === 'fb' || raw.includes('facebook')) {
    return 'facebook';
  }
  if (
    raw === 'youtube' ||
    raw === 'yt' ||
    raw.includes('youtube') ||
    raw.includes('youtu.be')
  ) {
    return 'youtube';
  }
  if (raw === 'pinterest' || raw.includes('pinterest')) {
    return 'pinterest';
  }
  if (
    raw === 'x' ||
    raw === 'twitter' ||
    raw.includes('twitter.com') ||
    /(?:^|[:/\.])x\.com(?:\/|$|\?)/.test(raw)
  ) {
    return 'x';
  }
  if (raw === 'tiktok' || raw.includes('tiktok')) {
    return 'tiktok';
  }
  return 'web';
}

export function accentStyle(key: AccentKey): { color: string } {
  return { color: `var(${ACCENT_TOKEN[key]})` };
}

export type TintKey = 'brand' | 'whatsapp';

export const TINT_CLASS: Record<TintKey, 'hub-pill-brand' | 'hub-pill-wa'> = {
  brand: 'hub-pill-brand',
  whatsapp: 'hub-pill-wa',
};

export const RING_CLASS: Record<TintKey, 'hub-ring-brand' | 'hub-ring-wa'> = {
  brand: 'hub-ring-brand',
  whatsapp: 'hub-ring-wa',
};

export function tintClass(key: TintKey): string {
  return TINT_CLASS[key];
}

export function ringClass(key: TintKey): string {
  return RING_CLASS[key];
}
