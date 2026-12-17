'use client';

import { useState } from 'react';
import { useClientLogos, findLogo } from './useClientLogos';

// Brand or retailer logo on a white tile, falling back to the initial when no
// logo is uploaded or the image fails to load.
export default function BrandAvatar({ name, size = 36, className = '', logoOnly = false }: { name: string; size?: number; className?: string; logoOnly?: boolean }) {
  const logos = useClientLogos();
  const src = findLogo(logos, name);
  const [failed, setFailed] = useState<string | null>(null);
  const radius = size >= 40 ? 'rounded-xl' : 'rounded-lg';

  if (src && failed !== src) {
    return (
      <span
        className={`grid shrink-0 place-items-center overflow-hidden border border-slate-200 bg-white ${radius} ${className}`}
        style={{ width: size, height: size }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- remote logo URLs of unknown size */}
        <img src={src} alt={`${name} logo`} className="h-full w-full object-contain p-1" onError={() => setFailed(src)} />
      </span>
    );
  }
  if (logoOnly) return null;
  return (
    <span
      className={`grid shrink-0 place-items-center bg-gradient-to-br from-slate-100 to-slate-200 font-semibold text-slate-600 ${radius} ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
      aria-hidden="true"
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
