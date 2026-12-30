'use client';

import { useId } from 'react';

interface PylkoorsArcadeTitleProps {
  className?: string;
}

/**
 * Giant fiery yellow-to-orange-to-red italic arcade marquee wordmark
 * designed to overlap the top edge of the white-bordered portrait grid.
 */
export function PylkoorsArcadeTitle({ className = '' }: PylkoorsArcadeTitleProps) {
  const uid = useId().replace(/:/g, '');
  const fillId = `pylkoors-fill-${uid}`;
  const shadowId = `pylkoors-shadow-${uid}`;

  return (
    <div className={`relative z-20 flex justify-center select-none pointer-events-none ${className}`}>
      <svg
        viewBox="0 0 860 155"
        role="img"
        aria-label="PYLKOORS"
        className="w-full max-w-[600px] sm:max-w-[680px] h-auto overflow-visible drop-shadow-[0_10px_22px_rgba(0,0,0,0.92)]"
      >
        <defs>
          <linearGradient id={fillId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#fff35c" />
            <stop offset="40%" stopColor="#ffb800" />
            <stop offset="72%" stopColor="#ff5500" />
            <stop offset="100%" stopColor="#c40808" />
          </linearGradient>
          <linearGradient id={shadowId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#7a0909" />
            <stop offset="100%" stopColor="#140202" />
          </linearGradient>
        </defs>

        {/* Extruded arcade block shadow */}
        <text
          x="434"
          y="128"
          textAnchor="middle"
          fontStyle="italic"
          fontWeight="900"
          fontSize="138"
          letterSpacing="-3"
          fill={`url(#${shadowId})`}
          stroke="#120202"
          strokeWidth="22"
          strokeLinejoin="round"
          className="font-arcade"
          transform="skewX(-6) translate(12, 0)"
        >
          PYLKOORS
        </text>

        {/* Primary fiery gradient lettering */}
        <text
          x="426"
          y="119"
          textAnchor="middle"
          fontStyle="italic"
          fontWeight="900"
          fontSize="138"
          letterSpacing="-3"
          fill={`url(#${fillId})`}
          stroke="#190404"
          strokeWidth="12"
          strokeLinejoin="round"
          paintOrder="stroke fill"
          className="font-arcade"
          transform="skewX(-6) translate(12, 0)"
        >
          PYLKOORS
        </text>
      </svg>
    </div>
  );
}

interface SelectGooierTitleProps {
  label?: string;
  className?: string;
}

/**
 * Classic arcade footer prompt matching the fiery italic "SELECT GOOIER" lettering
 * right underneath the portrait grid.
 */
export function SelectGooierTitle({ label = 'SELECT GOOIER', className = '' }: SelectGooierTitleProps) {
  const uid = useId().replace(/:/g, '');
  const fillId = `select-fill-${uid}`;

  return (
    <div className={`flex justify-center select-none ${className}`}>
      <svg
        viewBox="0 0 640 76"
        role="heading"
        aria-level={2}
        aria-label={label}
        className="w-full max-w-[360px] sm:max-w-[440px] h-auto overflow-visible drop-shadow-[0_6px_14px_rgba(0,0,0,0.95)]"
      >
        <defs>
          <linearGradient id={fillId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#fff04d" />
            <stop offset="48%" stopColor="#ff9d00" />
            <stop offset="100%" stopColor="#d91616" />
          </linearGradient>
        </defs>

        <text
          x="324"
          y="60"
          textAnchor="middle"
          fontStyle="italic"
          fontWeight="900"
          fontSize="58"
          letterSpacing="3"
          fill="#2b0404"
          stroke="#0a0101"
          strokeWidth="10"
          strokeLinejoin="round"
          className="font-arcade"
          transform="skewX(-7) translate(8, 0)"
        >
          {label}
        </text>

        <text
          x="320"
          y="55"
          textAnchor="middle"
          fontStyle="italic"
          fontWeight="900"
          fontSize="58"
          letterSpacing="3"
          fill={`url(#${fillId})`}
          stroke="#190404"
          strokeWidth="6"
          strokeLinejoin="round"
          paintOrder="stroke fill"
          className="font-arcade"
          transform="skewX(-7) translate(8, 0)"
        >
          {label}
        </text>
      </svg>
    </div>
  );
}

/**
 * Derive matching full-body fighter sprite path when an avatar uses `/avatars/<n>.jpg`.
 */
export function getFighterSpriteUrl(avatarUrl: string | undefined | null): string | undefined {
  if (!avatarUrl) return undefined;
  const match = String(avatarUrl).match(/\/avatars\/(\d+)\.(?:jpg|jpeg|png|webp)$/i);
  return match ? `/fighters/${match[1]}.png` : undefined;
}
