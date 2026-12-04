import { notFound } from 'next/navigation';
import { toClientCatalogConfig } from '../../lib/catalog/resolve';
import { renderHubPage } from '../../lib/commerce/renderHubPage';
import { isTenantSlug } from '../../lib/commerce/tenant';
import { resolveCommerce } from '../../lib/commerceResolver';
import { toClientEcometriConfig } from '../../lib/ecometri/normalize';
import { safeLog } from '../../lib/security';

export const revalidate = 30;

export default async function ComercioServerPage({
  params,
}: {
  params: { comercio: string };
}) {
  if (!isTenantSlug(params.comercio)) {
    notFound();
  }

  let resolved = null;
  try {
    resolved = await resolveCommerce(params.comercio);
  } catch (err) {
    safeLog('comercio.page', err);
    notFound();
  }

  if (!resolved) {
    return notFound();
  }

  const { commerceId, data } = resolved;

  return renderHubPage({
    commerceId,
    data,
    catalog: toClientCatalogConfig(data),
    ecometriClient: toClientEcometriConfig(data?.ecometri),
    surtio: undefined,
  });
}
