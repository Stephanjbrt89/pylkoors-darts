'use client';

import React from 'react';
import Link from 'next/link';
import { ArcadeLogo } from './ArcadeLogo';
import { formatRecordLabel, formatRecordValue } from '@/lib/services/statsService';

export interface BrokenRecordEntry {
  type: string;
  value: number;
  label?: string;
}

interface NewRecordModalProps {
  show: boolean;
  type: string;
  value: number;
  playerName: string;
  extraRecords?: BrokenRecordEntry[];
  onClose?: () => void;
}

export const NewRecordModal = ({
  show,
  type,
  value,
  playerName,
  extraRecords = [],
  onClose,
}: NewRecordModalProps) => {
  if (!show) return null;

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-6 bg-black/95 backdrop-blur-2xl animate-in fade-in duration-500">
      {/* Golden Rays */}
      <div className="absolute inset-0 bg-[radial-gradient(circle,rgba(251,191,36,0.15)_0%,transparent_70%)] animate-pulse" />

      <div className="relative text-center flex flex-col items-center max-w-2xl animate-in zoom-in duration-700">
        <div className="mb-8 scale-110 sm:scale-125">
          <ArcadeLogo />
        </div>

        <div className="bg-gradient-to-r from-amber-600 via-yellow-400 to-amber-600 text-black font-black px-8 sm:px-10 py-3 rotate-2 text-2xl sm:text-3xl mb-8 shadow-[0_0_50px_rgba(251,191,36,0.6)] uppercase italic tracking-tighter">
          WORLD RECORD SMASHED!
        </div>

        <h2 className="text-6xl sm:text-8xl font-black italic text-white uppercase tracking-tighter leading-none mb-5 drop-shadow-[0_0_30px_rgba(255,255,255,0.5)]">
          {playerName}
        </h2>

        <p className="text-amber-500 font-black text-2xl sm:text-3xl uppercase tracking-[0.4em] mb-6 animate-pulse">
          {formatRecordLabel(type)}
        </p>

        <div className="text-[7rem] sm:text-[11rem] leading-none font-black text-white italic drop-shadow-[0_0_70px_rgba(251,191,36,0.8)] mb-6 tabular-nums">
          {formatRecordValue(type, value)}
        </div>

        {extraRecords.length > 0 && (
          <div className="mb-8 flex flex-wrap items-center justify-center gap-3">
            {extraRecords.map((rec, i) => (
              <div
                key={`${rec.type}-${i}`}
                className="rounded-xl border border-amber-400/50 bg-amber-950/50 px-4 py-2 text-xs font-black uppercase tracking-wider text-amber-200 tabular-nums"
              >
                {rec.label || formatRecordLabel(rec.type)}: {formatRecordValue(rec.type, rec.value)}
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-4">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="bg-amber-500 hover:bg-amber-400 text-black px-10 py-5 rounded-full font-black text-2xl uppercase tracking-tighter transition shadow-[0_0_40px_rgba(245,158,11,0.45)] italic cursor-pointer"
            >
              Continue
            </button>
          )}
          <Link
            href="/"
            className="bg-white text-black px-14 py-5 rounded-full font-black text-2xl uppercase tracking-tighter hover:scale-105 transition-all shadow-[0_0_50px_rgba(255,255,255,0.3)] italic"
          >
            CLAIM GLORY
          </Link>
        </div>
      </div>
    </div>
  );
};