'use client';

import { useEffect, useRef, useState } from 'react';
import type { PublicHubData } from '../../lib/commerce/publicHub';
import { ringClass } from '../../lib/hub/glass';
import { HUB_COPY } from '../../lib/hub/microcopy';
import { formatHubUrl, resolveButtonAvatarUrl, WhatsappMonoIcon } from './icons';

export type HubNewsRailData = Pick<PublicHubData, 'channels'>;

export default function HubNewsRail({
  data,
  renderApi = '',
}: {
  data: HubNewsRailData;
  renderApi?: string;
}) {
  const [failedIdx, setFailedIdx] = useState<Record<number, boolean>>({});
  const imgRefs = useRef<Record<number, HTMLImageElement | null>>({});

  useEffect(() => {
    const preHydrationFailed: number[] = [];
    for (const [k, img] of Object.entries(imgRefs.current)) {
      if (img && img.complete && img.naturalWidth === 0) {
        preHydrationFailed.push(Number(k));
      }
    }
    if (preHydrationFailed.length > 0) {
      setFailedIdx((prev) => {
        const next = { ...prev };
        for (const i of preHydrationFailed) next[i] = true;
        return next;
      });
    }
  }, [data.channels]);

  if (!data.channels || data.channels.length === 0) return null;

  return (
    <section className="hub-section w-full flex flex-col gap-3">
      <h2 className="text-xs font-semibold uppercase tracking-wider hub-ink-on-dark-muted">
        {HUB_COPY.news}
      </h2>

      <div className="hub-rail gap-3">
        {data.channels.map((btn, idx) => {
          const href = formatHubUrl(btn.url, btn.phone);
          const avatarUrl = resolveButtonAvatarUrl(btn, renderApi);
          const showAvatar = Boolean(avatarUrl) && !failedIdx[idx];

          return (
            <a
              key={`${btn.name}-${idx}`}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="hub-focus-dark flex w-[78px] shrink-0 flex-col items-center gap-2 rounded-xl py-1 text-center"
            >
              <div
                className={`hub-icon-slot ${ringClass('whatsapp')} w-14 h-14 rounded-full overflow-hidden flex items-center justify-center shrink-0`}
              >
                {showAvatar ? (
                  <img
                    ref={(el) => {
                      imgRefs.current[idx] = el;
                    }}
                    src={avatarUrl}
                    alt={btn.name}
                    width={56}
                    height={56}
                    className="w-full h-full object-cover"
                    onError={() => setFailedIdx((p) => ({ ...p, [idx]: true }))}
                  />
                ) : (
                  <WhatsappMonoIcon size={22} accented />
                )}
              </div>
              <span className="text-xs font-medium hub-ink-on-dark line-clamp-2 w-full leading-snug">
                {btn.name}
              </span>
            </a>
          );
        })}
      </div>
    </section>
  );
}
