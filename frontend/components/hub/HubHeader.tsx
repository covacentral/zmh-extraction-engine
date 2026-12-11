'use client';

import { useState } from 'react';
import type { PublicHubData } from '../../lib/commerce/publicHub';
import { ringClass } from '../../lib/hub/glass';

export type HubHeaderData = Pick<
  PublicHubData,
  'businessName' | 'avatarJid' | 'city' | 'category' | 'businessType'
>;

export default function HubHeader({
  data,
  renderApi = '',
}: {
  data: HubHeaderData;
  renderApi?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const descriptor = data.city || data.category || data.businessType || '';
  const avatarSrc =
    data.avatarJid && !imgFailed
      ? `${renderApi}/api/avatar/${encodeURIComponent(data.avatarJid)}`
      : '';
  const initials = (data.businessName || 'BM')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');

  return (
    <header className="hub-glass-header w-full flex items-center gap-3.5 mt-1">
      <div
        className={`hub-icon-slot ${ringClass('brand')} w-[52px] h-[52px] rounded-full overflow-hidden shrink-0 flex items-center justify-center`}
      >
        {avatarSrc ? (
          <img
            src={avatarSrc}
            alt={data.businessName}
            width={52}
            height={52}
            className="w-full h-full object-cover"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span className="text-sm font-bold hub-ink-on-dark select-none">
            {initials}
          </span>
        )}
      </div>

      <div className="flex flex-col min-w-0 flex-1">
        <h1 className="text-base font-bold hub-ink-on-dark leading-snug break-words">
          {data.businessName}
        </h1>
        {descriptor && (
          <p className="text-xs hub-ink-on-dark-muted mt-0.5 leading-snug break-words">
            {descriptor}
          </p>
        )}
      </div>
    </header>
  );
}
