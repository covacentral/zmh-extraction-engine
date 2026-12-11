'use client';

import { useState } from 'react';
import type { PublicHubData } from '../../lib/commerce/publicHub';
import { tintClass } from '../../lib/hub/glass';
import { HUB_COPY } from '../../lib/hub/microcopy';
import {
  ChevronRightMonoIcon,
  formatHubUrl,
  resolveButtonAvatarUrl,
  WhatsappMonoIcon,
} from './icons';

export type HubAdvisorsData = Pick<PublicHubData, 'waChats'>;

export default function HubAdvisors({
  data,
  renderApi = '',
}: {
  data: HubAdvisorsData;
  renderApi?: string;
}) {
  const [activeTab, setActiveTab] = useState<string>('all');
  const [failedIdx, setFailedIdx] = useState<Record<string, boolean>>({});

  if (!data.waChats || data.waChats.length === 0) return null;

  const uniqueRoles = Array.from(
    new Set(data.waChats.map((b) => (b.role || '').trim()).filter(Boolean))
  );
  const hasTabs = uniqueRoles.length > 1;
  const visible =
    activeTab === 'all'
      ? data.waChats
      : data.waChats.filter((b) => (b.role || '').trim() === activeTab);

  return (
    <section className="hub-section w-full flex flex-col gap-2.5">
      <h2 className="text-xs font-semibold uppercase tracking-wider hub-ink-on-dark-muted">
        {HUB_COPY.advisors}
      </h2>

      {hasTabs && (
        <div role="tablist" aria-label={HUB_COPY.advisors} className="hub-rail gap-1.5 pb-1">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'all'}
            onClick={() => setActiveTab('all')}
            className="hub-tab shrink-0 px-3.5 py-1.5 text-xs font-semibold"
          >
            Todos ({data.waChats.length})
          </button>
          {uniqueRoles.map((role) => {
            const count = data.waChats.filter((b) => (b.role || '').trim() === role).length;
            return (
              <button
                key={role}
                type="button"
                role="tab"
                aria-selected={activeTab === role}
                onClick={() => setActiveTab(role)}
                className="hub-tab shrink-0 px-3.5 py-1.5 text-xs font-semibold"
              >
                {role} ({count})
              </button>
            );
          })}
        </div>
      )}

      <div className="flex flex-col w-full">
        {visible.map((btn, idx) => {
          const href = formatHubUrl(btn.url, btn.phone);
          const avatarUrl = resolveButtonAvatarUrl(btn, renderApi);
          const key = `${btn.name}-${btn.phone}-${idx}`;
          const showAvatar = Boolean(avatarUrl) && !failedIdx[key];

          return (
            <a
              key={key}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${HUB_COPY.whatsapp} ${btn.name}`}
              className="hub-row justify-between gap-3 py-2.5 px-1 rounded-lg"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="hub-icon-slot w-11 h-11 rounded-full overflow-hidden shrink-0 flex items-center justify-center">
                  {showAvatar ? (
                    <img
                      src={avatarUrl}
                      alt={btn.name}
                      width={44}
                      height={44}
                      className="w-full h-full object-cover"
                      onError={() => setFailedIdx((p) => ({ ...p, [key]: true }))}
                    />
                  ) : (
                    <WhatsappMonoIcon size={19} accented />
                  )}
                </div>

                <div className="flex flex-col min-w-0 flex-1">
                  <span className="text-sm font-semibold hub-ink-on-dark leading-snug break-words">
                    {btn.name}
                  </span>
                  <span className="text-xs hub-ink-on-dark-muted mt-0.5 leading-snug break-words">
                    {btn.role || HUB_COPY.whatsapp}
                  </span>
                </div>
              </div>

              <span
                aria-hidden="true"
                className={`hub-pill ${tintClass('whatsapp')} shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold`}
              >
                <WhatsappMonoIcon size={14} accented />
                <ChevronRightMonoIcon size={13} />
              </span>
            </a>
          );
        })}
      </div>
    </section>
  );
}
