'use client';

import { useId } from 'react';

interface BankJobLogoProps {
  className?: string;
  compact?: boolean;
}

/**
 * Embossed brass-and-steel "BANK JOB" wordmark rendered with unique SVG gradient IDs.
 */
export function BankJobLogo({ className = '', compact = false }: BankJobLogoProps) {
  const uid = useId().replace(/:/g, '');
  const goldId = `bank-job-gold-${uid}`;
  const steelId = `bank-job-steel-${uid}`;

  return (
    <div className={`flex justify-center select-none pointer-events-none ${className}`}>
      <svg
        viewBox={compact ? '0 0 540 120' : '0 0 640 155'}
        role="img"
        aria-label="Bank Job"
        className={`h-auto overflow-visible drop-shadow-[0_10px_24px_rgba(0,0,0,0.92)] ${
          compact ? 'w-[220px] sm:w-[270px]' : 'w-[290px] sm:w-[390px]'
        }`}
      >
        <defs>
          <linearGradient id={goldId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#fff4b8" />
            <stop offset="35%" stopColor="#fbbf24" />
            <stop offset="72%" stopColor="#c77b16" />
            <stop offset="100%" stopColor="#6e3a04" />
          </linearGradient>
          <linearGradient id={steelId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#52525b" />
            <stop offset="50%" stopColor="#27272a" />
            <stop offset="100%" stopColor="#09090b" />
          </linearGradient>
        </defs>

        {compact ? (
          <>
            <text
              x="270"
              y="92"
              textAnchor="middle"
              fontWeight="900"
              fontSize="94"
              letterSpacing="5"
              fill={`url(#${steelId})`}
              stroke="#0a0a0c"
              strokeWidth="18"
              strokeLinejoin="round"
              className="font-arcade uppercase"
            >
              BANK JOB
            </text>
            <text
              x="270"
              y="88"
              textAnchor="middle"
              fontWeight="900"
              fontSize="94"
              letterSpacing="5"
              fill={`url(#${goldId})`}
              stroke="#271604"
              strokeWidth="6"
              strokeLinejoin="round"
              paintOrder="stroke fill"
              className="font-arcade uppercase"
            >
              BANK JOB
            </text>
          </>
        ) : (
          <>
            {/* Riveted shield backing */}
            <path
              d="M120 26 L520 26 L552 78 L520 132 L120 132 L88 78 Z"
              fill={`url(#${steelId})`}
              stroke="#d4a24c"
              strokeWidth="5"
              strokeLinejoin="round"
            />
            <circle cx="116" cy="78" r="5" fill="#d4a24c" />
            <circle cx="524" cy="78" r="5" fill="#d4a24c" />

            <text
              x="320"
              y="107"
              textAnchor="middle"
              fontWeight="900"
              fontSize="98"
              letterSpacing="7"
              fill="#0a0500"
              stroke="#0a0500"
              strokeWidth="12"
              strokeLinejoin="round"
              className="font-arcade uppercase"
            >
              BANK JOB
            </text>
            <text
              x="320"
              y="103"
              textAnchor="middle"
              fontWeight="900"
              fontSize="98"
              letterSpacing="7"
              fill={`url(#${goldId})`}
              stroke="#331d05"
              strokeWidth="4"
              strokeLinejoin="round"
              paintOrder="stroke fill"
              className="font-arcade uppercase"
            >
              BANK JOB
            </text>
          </>
        )}
      </svg>
    </div>
  );
}
