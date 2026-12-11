'use client';

import type { PublicHubData } from '../../lib/commerce/publicHub';
import { tintClass } from '../../lib/hub/glass';
import { HUB_COPY } from '../../lib/hub/microcopy';
import { MapPinMonoIcon } from './icons';

export type HubLocationData = Pick<PublicHubData, 'location'>;

export default function HubLocation({ data }: { data: HubLocationData }) {
  const loc = data.location;
  if (!loc) return null;

  const displayLabel = loc.label || loc.address || '';
  const hasCoords = loc.lat !== null && loc.lng !== null;
  if (!displayLabel && !hasCoords) return null;

  const mapsQuery = hasCoords
    ? `${loc.lat},${loc.lng}`
    : encodeURIComponent(displayLabel);
  const embedUrl = `https://maps.google.com/maps?q=${mapsQuery}&z=16&ie=UTF8&iwloc=&output=embed`;
  const mapsLink = loc.mapUrl || `https://maps.google.com/maps?q=${mapsQuery}`;

  return (
    <section className="hub-section w-full overflow-hidden flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <span className="hub-icon-slot w-10 h-10 rounded-xl shrink-0 flex items-center justify-center">
            <MapPinMonoIcon size={18} accented />
          </span>
          <div className="flex flex-col min-w-0 flex-1">
            <h2 className="text-xs font-semibold uppercase tracking-wider hub-ink-on-dark-muted">
              {HUB_COPY.location}
            </h2>
            {displayLabel && (
              <p className="text-sm font-semibold hub-ink-on-dark mt-0.5 leading-snug break-words">
                {displayLabel}
              </p>
            )}
          </div>
        </div>

        <a
          href={mapsLink}
          target="_blank"
          rel="noopener noreferrer"
          className={`hub-pill ${tintClass('brand')} shrink-0 inline-flex min-h-[38px] items-center justify-center px-3.5 py-2 text-xs font-bold`}
        >
          {HUB_COPY.directions}
        </a>
      </div>

      <div className="hub-divider w-full overflow-hidden rounded-xl pt-3">
        <div className="w-full overflow-hidden rounded-xl">
          <iframe
            title={HUB_COPY.location}
            src={embedUrl}
            width="100%"
            height="220"
            className="hub-map-frame w-full"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      </div>
    </section>
  );
}
