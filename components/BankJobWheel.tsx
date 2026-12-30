'use client';

import { Lock, LockOpen } from 'lucide-react';

interface BankJobWheelProps {
  unlocked: boolean;
  spinKey: number;
  alert?: boolean;
}

/**
 * Interactive spoked brass vault handle wheel beneath the 5 code locks.
 * Spins cleanly via CSS transform whenever a code pops open.
 */
export function BankJobWheel({ unlocked, spinKey, alert = false }: BankJobWheelProps) {
  return (
    <div className="relative flex items-center justify-center w-24 h-24 sm:w-28 sm:h-28 select-none">
      <div
        key={spinKey}
        className={`relative w-full h-full ${spinKey > 0 ? 'animate-vault-wheel' : ''}`}
      >
        <svg viewBox="0 0 120 120" className="w-full h-full drop-shadow-[0_6px_16px_rgba(0,0,0,0.9)]">
          <defs>
            <linearGradient id="wheel-brass" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fde68a" />
              <stop offset="45%" stopColor="#b58129" />
              <stop offset="100%" stopColor="#452708" />
            </linearGradient>
          </defs>
          {/* Spoke handles extending past rim */}
          {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
            <line
              key={angle}
              x1="60"
              y1="60"
              x2="60"
              y2="6"
              stroke="url(#wheel-brass)"
              strokeWidth="6"
              strokeLinecap="round"
              transform={`rotate(${angle} 60 60)`}
            />
          ))}
          {/* Outer rim */}
          <circle cx="60" cy="60" r="36" fill="none" stroke="url(#wheel-brass)" strokeWidth="9" />
          <circle cx="60" cy="60" r="36" fill="none" stroke="#18181b" strokeWidth="1.5" />
          {/* Inner hub */}
          <circle cx="60" cy="60" r="19" fill="#18181b" stroke="url(#wheel-brass)" strokeWidth="4" />
        </svg>
      </div>

      {/* Center padlock badge */}
      <div
        className={`absolute flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border-2 shadow-lg transition-colors duration-200 ${
          unlocked
            ? 'border-emerald-300 bg-emerald-500 text-black'
            : alert
            ? 'border-red-300 bg-red-600 text-white'
            : 'border-amber-300 bg-zinc-950 text-amber-400'
        }`}
      >
        {unlocked ? (
          <LockOpen className="h-5 w-5" strokeWidth={2.75} />
        ) : (
          <Lock className="h-4 w-4 sm:h-5 sm:w-5" strokeWidth={2.75} />
        )}
      </div>
    </div>
  );
}
