import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { buildHubIconUrls, buildHubMetadata } from '../../lib/commerce/renderHubPage';
import { CANONICAL_SITE_ORIGIN, isTenantSlug } from '../../lib/commerce/tenant';
import { resolveCommerce } from '../../lib/commerceResolver';
import { safeLog } from '../../lib/security';
import CommerceHeadSync from './CommerceHeadSync';

export async function generateMetadata({
  params,
}: {
  params: { comercio: string };
}): Promise<Metadata> {
  if (!isTenantSlug(params.comercio)) {
    return {};
  }

  try {
    const resolved = await resolveCommerce(params.comercio);
    if (!resolved) return {};
    return buildHubMetadata(resolved.data, CANONICAL_SITE_ORIGIN);
  } catch (err) {
    safeLog('comercio.metadata', err);
    return {};
  }
}

export default async function CommerceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: { comercio: string };
}) {
  if (!isTenantSlug(params.comercio)) {
    notFound();
  }

  let resolved = null;
  try {
    resolved = await resolveCommerce(params.comercio);
  } catch (err) {
    safeLog('comercio.layout', err);
    notFound();
  }

  if (!resolved) {
    return notFound();
  }

  const businessName =
    typeof resolved.data?.businessName === 'string' ? resolved.data.businessName.trim() : '';
  const icons = buildHubIconUrls(resolved.data);

  return (
    <>
      {icons && businessName && (
        <CommerceHeadSync
          businessName={businessName}
          iconUrl={icons.circleIconUrl}
          appleIconUrl={icons.rasterIconUrl}
        />
      )}
      {children}
    </>
  );
}
