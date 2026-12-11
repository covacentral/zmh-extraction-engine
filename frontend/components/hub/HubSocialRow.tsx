'use client';

import type { PublicHubData } from '../../lib/commerce/publicHub';
import { formatHubUrl, SocialMonoIcon } from './icons';

export type HubSocialRowData = Pick<PublicHubData, 'socialLinks'>;

export default function HubSocialRow({ data }: { data: HubSocialRowData }) {
  if (!data.socialLinks || data.socialLinks.length === 0) return null;

  return (
    <nav aria-label="Redes" className="hub-section w-full">
      <div className="flex flex-wrap items-center justify-around gap-2">
        {data.socialLinks.map((btn, idx) => {
          const href = formatHubUrl(btn.url, btn.phone);
          return (
            <a
              key={`${btn.type}-${idx}`}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={btn.name}
              className="hub-focus-dark flex min-h-[44px] min-w-[64px] flex-1 flex-col items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-center"
            >
              <span className="hub-icon-slot flex h-9 w-9 items-center justify-center rounded-full">
                <SocialMonoIcon type={btn.type} name={btn.name} />
              </span>
              <span className="text-[11px] font-medium hub-ink-on-dark-muted leading-tight line-clamp-1 w-full">
                {btn.name}
              </span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
