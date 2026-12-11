'use client';

import { useState } from 'react';
import type { PublicHubData } from '../../lib/commerce/publicHub';
import { accentForNetwork } from '../../lib/hub/glass';
import { HUB_COPY } from '../../lib/hub/microcopy';
import { ChevronRightMonoIcon, formatHubUrl, GlobeMonoIcon } from './icons';

export type HubLinksData = Pick<PublicHubData, 'webLinks'>;

const INITIAL_VISIBLE_LINKS = 4;

export default function HubLinks({
  data,
  forceExpand = false,
}: {
  data: HubLinksData;
  forceExpand?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  if (!data.webLinks || data.webLinks.length === 0) return null;

  const isExpanded = expanded || forceExpand;
  const needToggle = data.webLinks.length > INITIAL_VISIBLE_LINKS && !forceExpand;
  const visible = isExpanded
    ? data.webLinks
    : data.webLinks.slice(0, INITIAL_VISIBLE_LINKS);

  return (
    <section className="hub-section w-full flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider hub-ink-on-dark-muted">
          {HUB_COPY.links}
        </h2>
        {needToggle && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="hub-link-quiet text-xs font-medium"
          >
            {isExpanded ? 'Menos' : `Ver todos (${data.webLinks.length})`}
          </button>
        )}
      </div>

      <div className="flex flex-col w-full">
        {visible.map((btn, idx) => {
          const href = formatHubUrl(btn.url, btn.phone);
          return (
            <a
              key={`${btn.name}-${idx}`}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="hub-row justify-between gap-3 py-2.5 px-1 rounded-lg"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span className="hub-icon-slot w-9 h-9 rounded-xl shrink-0 flex items-center justify-center">
                  <GlobeMonoIcon
                    size={17}
                    accentKey={accentForNetwork(btn.type || btn.url || btn.name)}
                  />
                </span>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="text-sm font-semibold hub-ink-on-dark leading-snug break-words">
                    {btn.name}
                  </span>
                  <span className="text-xs hub-ink-on-dark-muted mt-0.5 leading-snug break-words">
                    {btn.role || HUB_COPY.website}
                  </span>
                </div>
              </div>
              <span aria-hidden="true" className="hub-ink-on-dark-muted shrink-0">
                <ChevronRightMonoIcon size={15} />
              </span>
            </a>
          );
        })}
      </div>
    </section>
  );
}
