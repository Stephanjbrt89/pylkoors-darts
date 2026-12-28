'use client';
import React from 'react';
import { HOLE_PARS } from '@/lib/engines/golfConstants';
import { GolfEngine } from '@/lib/engines/golf';

export const GolfScorecard = ({ player, totalHoles, isActive }: any) => {
  const isEighteen = totalHoles === 18;
  const renderRow = (holes: number[], label: string, type: 'hole' | 'par' | 'score') => (
    <div className="flex flex-1 min-h-0 border-b border-white/10 last:border-b-0 w-full">
      {/* Label Column */}
      <div className={`${isEighteen ? 'w-14 md:w-16 text-[10px] md:text-xs' : 'w-16 md:w-20 text-xs md:text-sm'} px-1 bg-black/60 border-r border-white/15 font-black uppercase text-slate-300 flex items-center justify-center shrink-0 tracking-wide`}>
        {label}
      </div>
      {/* Hole Columns */}
      {holes.map((h) => {
        let val: string | number = '';
        let colorClass = type === 'hole' ? 'text-slate-300' : type === 'par' ? 'text-slate-400' : 'text-white';
        let bgClass = '';

        if (type === 'hole') val = h;
        if (type === 'par') val = HOLE_PARS[h];
        if (type === 'score') {
          const rawScore = player.holeScores[h];
          if (rawScore !== undefined) {
            val = HOLE_PARS[h] + rawScore;
            if (rawScore < 0) {
              colorClass = 'text-emerald-300 font-black';
              bgClass = 'bg-emerald-500/15';
            } else if (rawScore > 0) {
              colorClass = 'text-red-400 font-black';
              bgClass = 'bg-red-500/15';
            } else {
              colorClass = 'text-white font-black';
              bgClass = 'bg-white/5';
            }
          }
        }

        return (
          <div
            key={h}
            className={`flex-1 min-w-0 border-r border-white/10 text-center tabular-nums flex items-center justify-center ${
              isEighteen
                ? type === 'score'
                  ? 'text-base md:text-lg xl:text-xl font-black py-1.5'
                  : 'text-xs md:text-sm xl:text-base font-bold py-1'
                : type === 'score'
                ? 'text-xl md:text-2xl xl:text-3xl font-black py-2'
                : 'text-sm md:text-lg xl:text-xl font-bold py-1.5'
            } ${colorClass} ${bgClass}`}
          >
            {val}
          </div>
        );
      })}
      {/* Total Column */}
      <div className={`${isEighteen ? 'w-12 md:w-14' : 'w-14 md:w-18'} bg-white/10 flex flex-col items-center justify-center border-l border-white/15 shrink-0 tabular-nums`}>
        <span
          className={`font-black ${
            type === 'score'
              ? isEighteen
                ? 'text-base md:text-lg xl:text-xl text-yellow-300'
                : 'text-lg md:text-2xl xl:text-3xl text-yellow-300'
              : isEighteen
              ? 'text-xs md:text-sm text-yellow-400'
              : 'text-sm md:text-base xl:text-lg text-yellow-400'
          }`}
        >
          {type === 'par'
            ? holes.reduce((sum, h) => sum + HOLE_PARS[h], 0)
            : type === 'score'
            ? holes.reduce((sum, h) => sum + (player.holeScores[h] !== undefined ? HOLE_PARS[h] + player.holeScores[h] : 0), 0)
            : holes[0] === 1
            ? 'OUT'
            : 'IN'}
        </span>
      </div>
    </div>
  );

  const firstNine = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const backNine = [10, 11, 12, 13, 14, 15, 16, 17, 18];

  return (
    <div
      className={`w-full h-full flex flex-col bg-[#050806]/92 border-4 rounded-[1.75rem] overflow-hidden transition-all duration-500 shadow-2xl ${
        isActive
          ? 'border-emerald-400 ring-4 ring-emerald-500/20 z-20'
          : 'border-white/15 opacity-80 z-10'
      }`}
    >
      {/* Header */}
      <div
        className={`px-4 ${isEighteen ? 'py-2' : 'py-3 md:py-4'} flex justify-between items-center transition-colors shrink-0 ${
          isActive ? 'bg-[#10b981]' : 'bg-slate-900/95 border-b border-white/10'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={player.avatar_url}
            className={`${isEighteen ? 'w-10 h-10 md:w-12 md:h-12' : 'w-12 h-12 md:w-16 md:h-16'} rounded-full border-3 border-white/30 bg-black object-cover shrink-0 shadow-lg`}
            alt={player.username}
          />
          <h4 className={`font-black italic uppercase tracking-tighter leading-none truncate ${isEighteen ? 'text-xl md:text-2xl' : 'text-2xl md:text-3xl xl:text-4xl'} text-white drop-shadow`}>
            {player.username}
          </h4>
        </div>
        <div className="text-right shrink-0 ml-3">
          <span
            className={`font-black italic tabular-nums leading-none drop-shadow ${isEighteen ? 'text-3xl md:text-4xl' : 'text-4xl md:text-5xl xl:text-6xl'} ${
              player.totalScore <= 0 ? 'text-white' : isActive ? 'text-red-950' : 'text-red-400'
            }`}
          >
            {GolfEngine.formatGolfScore(player.totalScore)}
          </span>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col">
        {renderRow(firstNine, 'Hole', 'hole')}
        {renderRow(firstNine, 'Par', 'par')}
        {renderRow(firstNine, 'Score', 'score')}

        {isEighteen && (
          <>
            <div className="h-1.5 bg-emerald-500/20 shrink-0" />
            {renderRow(backNine, 'Hole', 'hole')}
            {renderRow(backNine, 'Par', 'par')}
            {renderRow(backNine, 'Score', 'score')}
          </>
        )}
      </div>
    </div>
  );
};