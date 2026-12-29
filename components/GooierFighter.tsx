'use client';

import { useEffect, useState } from 'react';
import { FightPlayer } from '@/lib/engines/fight';

interface GooierFighterProps {
  player: FightPlayer;
  isActive: boolean;
  isDamaged: boolean;
  isHealed: boolean;
  isAttacking: boolean;
  damageValue?: number | null;
  damageMultiplier?: number;
  healValue?: number | null;
  facing: 'right' | 'left';
  totalPlayers: number;
  shadowColor: string;
  spotlightClass: string;
  accentHex: string;
}

const MAX_LIVES = 9;

export function GooierFighter({
  player,
  isActive,
  isDamaged,
  isHealed,
  isAttacking,
  damageValue = null,
  damageMultiplier = 1,
  healValue = null,
  facing,
  totalPlayers,
  shadowColor,
  spotlightClass,
  accentHex,
}: GooierFighterProps) {
  const [trailLives, setTrailLives] = useState(player.lives);

  useEffect(() => {
    const delay = player.lives < trailLives ? 360 : 40;
    const timer = window.setTimeout(() => {
      setTrailLives(player.lives);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [player.lives, trailLives]);

  const fighterImageUrl = player.avatar_url
    ? player.avatar_url.replace('avatars', 'fighters').replace('.jpg', '.png')
    : '';

  const isActiveLive = Boolean(isActive && !player.isEliminated);
  const isLowHp = !player.isEliminated && player.lives <= 3;

  const hpPct = Math.max(0, Math.min(100, (player.lives / MAX_LIVES) * 100));
  const trailPct = Math.max(hpPct, Math.min(100, (trailLives / MAX_LIVES) * 100));

  const sizeTier =
    totalPlayers <= 2
      ? {
          plate: 'w-[250px] sm:w-[290px] xl:w-[340px]',
          portrait: 'w-12 h-12 xl:w-14 xl:h-14',
          name: 'text-xl xl:text-2xl',
          hpText: 'text-sm xl:text-base',
          barHeight: 'h-4 xl:h-[18px]',
          shield: 'w-11 h-12 xl:w-12 xl:h-14 text-2xl xl:text-3xl',
          spriteHeight: 'max-h-[54vh] xl:max-h-[58vh]',
          shadowWidth: 'w-48 xl:w-64 h-6 xl:h-7',
        }
      : totalPlayers <= 4
        ? {
            plate: 'w-[180px] sm:w-[205px] xl:w-[240px]',
            portrait: 'w-10 h-10 xl:w-11 xl:h-11',
            name: 'text-lg xl:text-xl',
            hpText: 'text-xs xl:text-sm',
            barHeight: 'h-3.5',
            shield: 'w-9 h-10 xl:w-10 xl:h-11 text-xl xl:text-2xl',
            spriteHeight: 'max-h-[44vh] xl:max-h-[48vh]',
            shadowWidth: 'w-36 xl:w-44 h-5',
          }
        : {
            plate: 'w-[138px] sm:w-[152px] xl:w-[178px]',
            portrait: 'w-8 h-8 xl:w-9 xl:h-9',
            name: 'text-sm xl:text-base',
            hpText: 'text-[11px] xl:text-xs',
            barHeight: 'h-3',
            shield: 'w-8 h-9 xl:w-9 xl:h-10 text-lg xl:text-xl',
            spriteHeight: 'max-h-[38vh] xl:max-h-[42vh]',
            shadowWidth: 'w-28 xl:w-32 h-4',
          };

  const barFillClass = player.isEliminated
    ? 'from-slate-700 to-slate-800'
    : player.lives > 6
      ? 'from-emerald-500 via-lime-400 to-emerald-300'
      : player.lives > 3
        ? 'from-orange-500 via-amber-400 to-yellow-300'
        : 'from-rose-700 via-red-500 to-amber-400';

  const lungeClass = isAttacking
    ? facing === 'right'
      ? 'animate-lunge-right'
      : 'animate-lunge-left'
    : '';

  const hitLabel =
    damageMultiplier === 3
      ? 'TRIPLE!'
      : damageMultiplier === 2
        ? 'DOUBLE!'
        : null;

  return (
    <div
      className={`relative flex flex-col items-center justify-end w-full h-full select-none transition-opacity duration-500 ${
        player.isEliminated ? 'opacity-60' : 'opacity-100'
      }`}
    >
      {/* 1. OVERHEAD ARCADE FIGHTER PLATE */}
      <div className={`relative z-30 flex flex-col items-center gap-1.5 mb-2 shrink-0 ${sizeTier.plate}`}>
        {/* Active turn indicator chevron */}
        <div className="h-4 flex items-center justify-center">
          {isActiveLive && (
            <div className="flex flex-col items-center animate-float">
              <span
                className="font-arcade italic font-black uppercase text-[11px] tracking-[0.22em] leading-none"
                style={{ color: accentHex, textShadow: '0 2px 4px rgba(0,0,0,0.95)' }}
              >
                ACTIVE
              </span>
              <span
                className="block w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[6px] mt-0.5"
                style={{ borderTopColor: accentHex }}
              />
            </div>
          )}
        </div>

        {/* Beveled gunmetal health plate */}
        <div
          className={`w-full p-1.5 bg-[#0b1018]/92 backdrop-blur-sm border-2 transition-colors duration-200 ${
            isActiveLive
              ? 'shadow-[0_10px_28px_rgba(0,0,0,0.8)]'
              : 'border-slate-500/70 shadow-[0_6px_18px_rgba(0,0,0,0.65)]'
          }`}
          style={{
            clipPath: 'polygon(10px 0%, 100% 0%, calc(100% - 10px) 100%, 0% 100%)',
            borderColor: isActiveLive ? accentHex : undefined,
          }}
        >
          <div className="flex items-center gap-2 px-1">
            {/* Corner portrait inset */}
            <div
              className={`relative shrink-0 overflow-hidden bg-slate-900 border-2 ${
                isActiveLive ? 'border-white' : 'border-slate-500'
              } ${sizeTier.portrait}`}
              style={{ clipPath: 'polygon(4px 0%, 100% 0%, calc(100% - 4px) 100%, 0% 100%)' }}
            >
              <img
                src={player.avatar_url}
                alt={player.username}
                referrerPolicy="no-referrer"
                className={`w-full h-full object-cover object-top ${player.isEliminated ? 'grayscale' : ''}`}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2 leading-none mb-1">
                <span
                  className={`font-arcade italic font-black uppercase tracking-wide truncate ${sizeTier.name} ${
                    isActiveLive ? 'text-white' : 'text-slate-100'
                  }`}
                  style={{ textShadow: '0 2px 4px rgba(0,0,0,0.9)' }}
                >
                  {player.username}
                </span>
                <span
                  className={`font-arcade italic font-extrabold tabular-nums whitespace-nowrap shrink-0 ${sizeTier.hpText} ${
                    player.isEliminated
                      ? 'text-red-400'
                      : isLowHp
                        ? 'text-red-400'
                        : 'text-amber-300'
                  }`}
                >
                  {player.isEliminated ? 'K.O.' : `${player.lives}/${MAX_LIVES}`}
                </span>
              </div>

              {/* Segmented health bar with delayed trailing drain */}
              <div className={`relative w-full bg-slate-950 border border-white/25 overflow-hidden ${sizeTier.barHeight}`}>
                {/* Delayed damage trail bar */}
                <div
                  className="absolute inset-y-0 left-0 bg-gradient-to-r from-amber-100 via-yellow-200 to-white transition-all duration-300 ease-out"
                  style={{ width: `${trailPct}%` }}
                />
                {/* Live HP fill */}
                <div
                  className={`absolute inset-y-0 left-0 bg-gradient-to-r ${barFillClass} transition-all duration-150 ease-out`}
                  style={{ width: `${hpPct}%` }}
                />
                {/* Impact flash overlay */}
                {isDamaged && <div className="absolute inset-0 bg-white animate-hit-flash" />}
                {/* 9-pip arcade dividers */}
                <div className="absolute inset-0 grid grid-cols-9 pointer-events-none">
                  {Array.from({ length: MAX_LIVES }).map((_, i) => (
                    <div
                      key={i}
                      className={i < MAX_LIVES - 1 ? 'border-r border-black/55' : ''}
                    />
                  ))}
                </div>
              </div>

              {/* Low-HP explicit text cue (non-hue-only state) */}
              {isLowHp && (
                <p className="font-arcade italic font-black uppercase text-[10px] tracking-[0.2em] text-red-400 leading-none mt-1">
                  DANGER
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Target Sector Shields */}
        <div className="flex items-center justify-center gap-2">
          {player.sectors?.map((s: number) => (
            <div
              key={s}
              className={`relative flex items-center justify-center font-arcade italic font-black tabular-nums border-2 shadow-[0_6px_14px_rgba(0,0,0,0.7)] transition-transform duration-200 ${sizeTier.shield} ${
                player.isEliminated
                  ? 'bg-slate-900/90 border-slate-700 text-slate-500 line-through'
                  : isActiveLive
                    ? 'bg-gradient-to-b from-amber-200 via-yellow-400 to-amber-500 border-white text-slate-950 scale-105'
                    : 'bg-gradient-to-b from-slate-100 via-slate-200 to-slate-400 border-slate-900 text-slate-950'
              }`}
              style={{
                clipPath: 'polygon(0% 0%, 100% 0%, 100% 76%, 50% 100%, 0% 76%)',
              }}
            >
              <span className="leading-none -mt-0.5">{s}</span>
            </div>
          ))}
        </div>
      </div>

      {/* 2. FIGHTER SPRITE + GROUNDING + COMBAT FX */}
      <div className={`relative flex-1 min-h-0 w-full flex items-end justify-center ${lungeClass}`}>
        <div
          className={`relative h-full flex items-end justify-center transition-transform duration-300 ${sizeTier.spriteHeight} ${
            isActiveLive ? 'scale-[1.06] z-20' : 'scale-100 z-10'
          } ${
            isDamaged ? 'animate-fighter-hit' : isActiveLive ? 'animate-breathing' : ''
          }`}
        >
          {/* Active fighter spotlight ring on floor */}
          {isActiveLive && (
            <div
              className={`absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full blur-xl animate-pulse pointer-events-none ${sizeTier.shadowWidth} ${spotlightClass}`}
            />
          )}

          {/* Grounded elliptical contact shadow */}
          <div
            className={`absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full pointer-events-none ${sizeTier.shadowWidth}`}
            style={{
              background: `radial-gradient(ellipse at center, ${shadowColor} 0%, rgba(0,0,0,0) 75%)`,
            }}
          />

          {/* Heal aura burst */}
          {isHealed && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-30">
              <div className="w-full h-full bg-gradient-to-t from-emerald-400/35 via-emerald-300/15 to-transparent rounded-full blur-md animate-heal-rise" />
            </div>
          )}

          {/* Character sprite (mirrored inward for right-side fighters) */}
          <img
            src={fighterImageUrl}
            referrerPolicy="no-referrer"
            className={`relative z-10 h-full w-auto max-w-full object-contain object-bottom transition-all duration-300 ${
              facing === 'left' ? '-scale-x-100' : ''
            } ${
              player.isEliminated
                ? 'grayscale contrast-125 brightness-75'
                : isActiveLive
                  ? 'brightness-110 contrast-105'
                  : 'brightness-95'
            }`}
            style={{
              filter: player.isEliminated
                ? undefined
                : isActiveLive
                  ? `drop-shadow(0 14px 20px ${shadowColor}) drop-shadow(0 0 10px ${accentHex}55)`
                  : `drop-shadow(0 12px 16px ${shadowColor})`,
            }}
            onError={(e) => {
              const img = e.target as HTMLImageElement;
              if (img.src !== player.avatar_url && player.avatar_url) {
                img.src = player.avatar_url;
              }
            }}
            alt={player.username}
          />

          {/* Impact radial spark burst + slash streak */}
          {isDamaged && (
            <div className="pointer-events-none absolute top-[46%] left-1/2 -translate-x-1/2 -translate-y-1/2 z-40">
              <svg
                viewBox="0 0 160 160"
                className="w-36 h-36 sm:w-44 sm:h-44 animate-spark-burst"
                aria-hidden="true"
              >
                <polygon
                  points="80,4 94,54 148,26 112,68 156,88 106,96 130,148 84,110 56,154 62,102 10,114 52,78 14,34 66,56"
                  fill={damageMultiplier >= 3 ? '#fef08a' : '#f59e0b'}
                  stroke="#ffffff"
                  strokeWidth="3"
                />
                <polygon
                  points="80,34 90,66 126,56 98,80 122,114 86,96 64,126 68,90 36,86 66,70"
                  fill="#ffffff"
                />
              </svg>
              <div className="absolute top-1/2 left-1/2 w-48 sm:w-64 h-2.5 bg-gradient-to-r from-transparent via-white to-transparent rounded-full animate-slash-streak" />
            </div>
          )}

          {/* Floating damage popup */}
          {isDamaged && damageValue !== null && damageValue > 0 && (
            <div className="pointer-events-none absolute top-[24%] left-1/2 -translate-x-1/2 z-50 flex flex-col items-center animate-impact whitespace-nowrap">
              {hitLabel && (
                <span
                  className="font-arcade italic font-black uppercase text-xl sm:text-2xl tracking-wider text-yellow-300 leading-none mb-0.5"
                  style={{ textShadow: '0 3px 0 #000' }}
                >
                  {hitLabel}
                </span>
              )}
              <span
                className="font-arcade italic font-black text-5xl sm:text-6xl px-4 py-1 bg-gradient-to-b from-amber-300 to-red-600 text-white -skew-x-12 border-2 border-black shadow-2xl leading-none tabular-nums"
                style={{ textShadow: '0 4px 0 rgba(0,0,0,0.85)' }}
              >
                -{damageValue} HP
              </span>
            </div>
          )}

          {/* Floating heal popup */}
          {isHealed && healValue !== null && healValue > 0 && (
            <div className="pointer-events-none absolute top-[24%] left-1/2 -translate-x-1/2 z-50 flex flex-col items-center animate-heal-rise whitespace-nowrap">
              <span
                className="font-arcade italic font-black uppercase text-lg sm:text-xl tracking-wider text-emerald-200 leading-none"
                style={{ textShadow: '0 2px 0 #000' }}
              >
                RECOVERY
              </span>
              <span
                className="font-arcade italic font-black text-4xl sm:text-5xl px-4 py-0.5 bg-emerald-500 text-slate-950 -skew-x-12 border-2 border-white shadow-2xl leading-none tabular-nums"
              >
                +{healValue} HP
              </span>
            </div>
          )}

          {/* Permanent K.O. stamp */}
          {player.isEliminated && (
            <div className="pointer-events-none absolute top-[52%] left-1/2 z-40 animate-ko-stamp">
              <span
                className="font-arcade italic font-black uppercase text-5xl sm:text-6xl text-red-500 px-4 py-0.5 bg-black/80 border-2 border-red-500 tracking-wider shadow-2xl"
                style={{ textShadow: '0 4px 0 #000' }}
              >
                K.O.
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}