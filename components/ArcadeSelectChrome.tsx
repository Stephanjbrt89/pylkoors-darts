'use client';

import { useId } from 'react';
import { Check, Maximize2 } from 'lucide-react';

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

export const ARCADE_SELECT_BG =
  'bg-[#08080a] bg-[radial-gradient(ellipse_at_top,rgba(56,52,48,0.42),#08080a_58%,#020203_100%)]';

interface ArcadePortraitTileProps {
  imageUrl: string;
  alt: string;
  label?: string;
  badgeText?: string;
  showCheck?: boolean;
  isSelected?: boolean;
  isDimmed?: boolean;
  enlargeLabel: string;
  onSelect: () => void;
  onEnlarge: () => void;
}

/**
 * Thick white-bordered square arcade portrait tile shared by all player, gooier,
 * and avatar select screens.
 */
export function ArcadePortraitTile({
  imageUrl,
  alt,
  label,
  badgeText,
  showCheck = false,
  isSelected = false,
  isDimmed = false,
  enlargeLabel,
  onSelect,
  onEnlarge,
}: ArcadePortraitTileProps) {
  return (
    <div
      className={`group relative aspect-square overflow-hidden rounded-xl border-[4px] sm:border-[5px] bg-black transition-all duration-150 ${
        isSelected
          ? 'border-amber-400 ring-[3px] ring-red-600 shadow-[0_0_24px_rgba(245,158,11,0.5)] scale-[1.02] z-10'
          : isDimmed
          ? 'border-white/45 opacity-45 hover:opacity-75'
          : 'border-white shadow-[0_6px_18px_rgba(0,0,0,0.85)] hover:border-amber-300 hover:scale-[1.03] hover:z-10'
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={isSelected}
        className="block h-full w-full cursor-pointer focus:outline-none"
      >
        <img
          src={imageUrl}
          alt={alt}
          className="h-full w-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
        />
        {label && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/65 to-transparent px-2 pt-5 pb-1.5 text-center">
            <p className="truncate font-arcade text-sm sm:text-base font-black italic uppercase tracking-wide text-white drop-shadow-[0_2px_4px_rgba(0,0,0,1)]">
              {label}
            </p>
          </div>
        )}
      </button>

      {isSelected && badgeText && (
        <div className="pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-0.5 rounded-sm border-2 border-black bg-amber-400 px-1.5 py-0.5 font-arcade text-xs sm:text-sm font-black italic leading-none text-black shadow">
          {showCheck && <Check className="h-3 w-3" strokeWidth={4} />}
          {badgeText}
        </div>
      )}

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onEnlarge();
        }}
        title={enlargeLabel}
        aria-label={enlargeLabel}
        className="absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-md border-2 border-white/85 bg-black/75 text-white opacity-90 transition hover:scale-110 hover:border-amber-400 hover:bg-amber-400 hover:text-black hover:opacity-100 cursor-pointer"
      >
        <Maximize2 className="h-3.5 w-3.5" strokeWidth={2.75} />
      </button>
    </div>
  );
}
