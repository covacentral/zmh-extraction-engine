import { db } from './firebaseAdmin';
import { PRIMARY_COMMERCE_ID, resolveTenantId } from './commerce/tenant';
import type { EcometriConfig } from './ecometri/types';
import { safeLog } from './security';
import type { SurtioConfig } from './surtio/types';

export interface CommerceDocument {
  businessName?: string;
  avatarJid?: string;
  themeHex?: string;
  catalog?: {
    provider?: 'ecometri' | 'surtio' | null;
  } | null;
  ecometri?: EcometriConfig;
  surtio?: SurtioConfig;
  [key: string]: unknown;
}

export interface ResolvedCommerce {
  commerceId: string;
  data: CommerceDocument;
  isAlias: boolean;
}

const CACHE_TTL_MS = 30_000;
let tenantCache: { data: CommerceDocument; expiresAt: number } | null = null;

/**
 * Single-tenant commerce resolver (D1 Layer 2).
 * Resolves ONLY `bodega-mayorista-monteria` and its 5 official aliases.
 * Any other slug returns `null` immediately with zero Firestore reads.
 */
export async function resolveCommerce(slugOrAlias: string): Promise<ResolvedCommerce | null> {
  if (!db || typeof slugOrAlias !== 'string') return null;

  const clean = slugOrAlias.trim().replace(/^\/+/, '');
  const tenantId = resolveTenantId(clean);
  if (!tenantId) {
    return null;
  }

  const isAlias = clean !== PRIMARY_COMMERCE_ID;
  const now = Date.now();

  if (tenantCache && tenantCache.expiresAt > now) {
    return {
      commerceId: PRIMARY_COMMERCE_ID,
      data: tenantCache.data,
      isAlias,
    };
  }

  try {
    const docSnap = await db.collection('comercios').doc(PRIMARY_COMMERCE_ID).get();
    if (!docSnap.exists) {
      return null;
    }

    const rawData = (docSnap.data() || {}) as CommerceDocument;
    tenantCache = {
      data: rawData,
      expiresAt: now + CACHE_TTL_MS,
    };

    return {
      commerceId: PRIMARY_COMMERCE_ID,
      data: rawData,
      isAlias,
    };
  } catch (err) {
    safeLog('commerceResolver', err);
    return null;
  }
}
