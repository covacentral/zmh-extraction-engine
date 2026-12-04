import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import CommerceHeadSync from './[comercio]/CommerceHeadSync';
import {
  buildHubIconUrls,
  buildHubMetadata,
  renderHubPage,
} from '../lib/commerce/renderHubPage';
import { CANONICAL_SITE_ORIGIN, PRIMARY_COMMERCE_ID } from '../lib/commerce/tenant';
import { resolveCommerce } from '../lib/commerceResolver';
import { safeLog } from '../lib/security';

export const revalidate = 30;

export async function generateMetadata(): Promise<Metadata> {
  try {
    const resolved = await resolveCommerce(PRIMARY_COMMERCE_ID);
    if (!resolved) {
      return {
        alternates: { canonical: CANONICAL_SITE_ORIGIN },
      };
    }
    return buildHubMetadata(resolved.data, CANONICAL_SITE_ORIGIN);
  } catch (err) {
    safeLog('root.metadata', err);
    return {
      alternates: { canonical: CANONICAL_SITE_ORIGIN },
    };
  }
}

export default async function RootHubPage() {
  let resolved = null;
  try {
    resolved = await resolveCommerce(PRIMARY_COMMERCE_ID);
  } catch (err) {
    safeLog('root.page', err);
    notFound();
  }

  if (!resolved) {
    return notFound();
  }

  const { commerceId, data } = resolved;
  const businessName = typeof data?.businessName === 'string' ? data.businessName.trim() : '';
  const icons = buildHubIconUrls(data);
  const hubContent = await renderHubPage({ commerceId, data });

  return (
    <>
      {icons && businessName && (
        <CommerceHeadSync
          businessName={businessName}
          iconUrl={icons.circleIconUrl}
          appleIconUrl={icons.rasterIconUrl}
        />
      )}
      {hubContent}
    </>
  );
}
