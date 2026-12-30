'use client';

import { useId } from 'react';

interface PuttPuttLogoProps {
  size?: 'sm' | 'md' | 'lg';
}

export function PuttPuttLogo({ size = 'md' }: PuttPuttLogoProps) {
  const uid = useId().replace(/:/g, '');
  const goldId = `pp-gold-${uid}`;
  const greenId = `pp-green-${uid}`;
  const widthClass = size === 'sm' ? 'w-44' : size === 'lg' ? 'w-80 sm:w-96' : 'w-60 sm:w-72';

  return (
    <svg
      viewBox="0 0 360 155"
      className={`${widthClass} h-auto select-none drop-shadow-[0_10px_18px_rgba(8,38,68,0.45)]`}
      role="img"
      aria-label="Putt Putt"
    >
      <defs>
        <linearGradient id={goldId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFF59D" />
          <stop offset="48%" stopColor="#FACC15" />
          <stop offset="100%" stopColor="#EA8C00" />
        </linearGradient>
        <linearGradient id={greenId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#86EFAC" />
          <stop offset="55%" stopColor="#22C55E" />
          <stop offset="100%" stopColor="#15803D" />
        </linearGradient>
      </defs>

      {/* Grass blades & flag accents */}
      <g transform="translate(278, 12)">
        <path d="M16 4 L16 62" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
        <path d="M18 8 L58 20 L18 35 Z" fill="#EF4444" stroke="#7F1D1D" strokeWidth="2.5" strokeLinejoin="round" />
      </g>

      <path
        d="M28 96 Q12 66 36 74 Q22 44 58 66 Q58 38 82 68 L82 108 Z"
        fill={`url(#${greenId})`}
        stroke="#0F3D1F"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path
        d="M332 102 Q348 70 322 76 Q336 48 300 72 Q296 42 272 72 L272 112 Z"
        fill={`url(#${greenId})`}
        stroke="#0F3D1F"
        strokeWidth="4"
        strokeLinejoin="round"
      />

      {/* Top word: PUTT */}
      <text
        x="176"
        y="72"
        textAnchor="middle"
        fontFamily="var(--font-arcade), Impact, sans-serif"
        fontWeight="900"
        fontSize="68"
        letterSpacing="2"
        fill={`url(#${goldId})`}
        stroke="#163E18"
        strokeWidth="12"
        paintOrder="stroke fill"
      >
        PUTT
      </text>

      {/* Bottom word: PUTT with golf ball accent */}
      <text
        x="184"
        y="132"
        textAnchor="middle"
        fontFamily="var(--font-arcade), Impact, sans-serif"
        fontWeight="900"
        fontSize="74"
        letterSpacing="3"
        fill={`url(#${goldId})`}
        stroke="#163E18"
        strokeWidth="13"
        paintOrder="stroke fill"
      >
        PUTT
      </text>

      {/* Cute dimpled golf ball nestled beside bottom word */}
      <g transform="translate(88, 102)">
        <circle cx="0" cy="0" r="21" fill="#FFFFFF" stroke="#0F3D1F" strokeWidth="4" />
        <circle cx="-6" cy="-6" r="2.1" fill="#CBD5E1" />
        <circle cx="2" cy="-9" r="2.1" fill="#CBD5E1" />
        <circle cx="-10" cy="3" r="2.1" fill="#CBD5E1" />
        <circle cx="-1" cy="2" r="2.1" fill="#CBD5E1" />
        <circle cx="7" cy="-1" r="2.1" fill="#CBD5E1" />
        <circle cx="2" cy="10" r="2.1" fill="#CBD5E1" />
        <path d="M-12 -10 A16 16 0 0 1 8 -14" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.9" fill="none" />
      </g>
    </svg>
  );
}
