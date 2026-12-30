// components/SquadSelect.tsx
'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { Maximize2, UserPlus, Check, X } from 'lucide-react';
import { ProfileService, type PlayerProfile } from '../lib/services/profileService';
import {
  PylkoorsArcadeTitle,
  SelectGooierTitle,
  getFighterSpriteUrl,
} from './ArcadeSelectChrome';
import { PortraitLightbox, type LightboxItem } from './PortraitLightbox';

interface Props {
  gameName: string;
  minPlayers?: number;
  maxPlayers?: number;
  onStart: (players: PlayerProfile[]) => void;
  onCancel: () => void;
}

export const SquadSelect = ({
  gameName,
  minPlayers = 1,
  maxPlayers = 4,
  onStart,
  onCancel,
}: Props) => {
  const [roster, setRoster] = useState<PlayerProfile[]>([]);
  const [selected, setSelected] = useState<PlayerProfile[]>([]);
  const [isStarting, setIsStarting] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    let savedPlayer: PlayerProfile | null = null;

    try {
      const saved =
        typeof window !== 'undefined' ? localStorage.getItem('pylkoors_player') : null;
      if (saved && saved !== '[object Object]') {
        const p = JSON.parse(saved) as Partial<PlayerProfile>;
        if (p && p.username) {
          savedPlayer = {
            id: String(p.id || p.username),
            username: String(p.username),
            avatar_url: String(p.avatar_url || '/avatars/1.jpg'),
          };
          queueMicrotask(() => {
            if (!cancelled && savedPlayer) {
              setSelected([savedPlayer]);
            }
          });
        }
      }
    } catch {}

    ProfileService.getPlayers()
      .then((players) => {
        if (cancelled) return;
        setRoster(players);
        if (savedPlayer && players.length > 0) {
          const match =
            players.find((r) => String(r.id) === String(savedPlayer?.id)) ||
            players.find(
              (r) =>
                String(r.username).toUpperCase() ===
                String(savedPlayer?.username).toUpperCase()
            );
          if (match) {
            setSelected([match]);
            try {
              localStorage.setItem('pylkoors_player', JSON.stringify(match));
            } catch {}
          }
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const handleConfirmStart = async () => {
    if (selected.length < minPlayers || isStarting) return;
    setIsStarting(true);
    try {
      const verified = await Promise.all(selected.map((p) => ProfileService.ensurePlayer(p)));
      try {
        const saved =
          typeof window !== 'undefined' ? localStorage.getItem('pylkoors_player') : null;
        if (saved && verified[0]) {
          const parsed = JSON.parse(saved) as Partial<PlayerProfile>;
          if (
            String(parsed?.username).toUpperCase() ===
            String(verified[0].username).toUpperCase()
          ) {
            localStorage.setItem('pylkoors_player', JSON.stringify(verified[0]));
          }
        }
      } catch {}
      onStart(verified);
    } catch {
      onStart(selected);
    } finally {
      setIsStarting(false);
    }
  };

  const togglePlayer = (player: PlayerProfile) => {
    const isAlreadySelected = selected.some((p) => String(p.id) === String(player.id));
    if (isAlreadySelected) {
      setSelected((prev) => prev.filter((p) => String(p.id) !== String(player.id)));
    } else if (selected.length < maxPlayers) {
      setSelected((prev) => [...prev, player]);
    } else if (maxPlayers === 1) {
      setSelected([player]);
    }
  };

  const isSquadFull = selected.length >= maxPlayers;

  const lightboxItems: LightboxItem[] = useMemo(
    () =>
      roster.map((player) => {
        const slotIdx = selected.findIndex((s) => String(s.id) === String(player.id));
        const isSelected = slotIdx !== -1;
        return {
          id: String(player.id),
          label: String(player.username),
          imageUrl: String(player.avatar_url || '/avatars/1.jpg'),
          secondaryImageUrl: getFighterSpriteUrl(player.avatar_url),
          subtitle: isSelected
            ? `Locked in slot P${slotIdx + 1} for ${gameName}`
            : `Ready for ${gameName}`,
          isSelected,
          slotLabel: isSelected ? `${slotIdx + 1}P` : undefined,
        };
      }),
    [gameName, roster, selected]
  );

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-[#08080a] bg-[radial-gradient(ellipse_at_top,rgba(56,52,48,0.42),#08080a_58%,#020203_100%)] text-white">
      <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-8">
        {/* Top subtle bar */}
        <div className="mb-3 flex w-full max-w-[660px] items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[11px] font-bold uppercase tracking-[0.22em] text-zinc-400">
            <span className="text-amber-400 font-black">{gameName}</span>
            <span className="text-zinc-600">·</span>
            <span>
              {selected.length}/{maxPlayers} Picked
            </span>
          </div>
          <Link
            href="/players"
            className="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950/80 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-zinc-200 transition hover:border-amber-400 hover:text-amber-300"
          >
            <UserPlus className="h-3.5 w-3.5" />
            New Player
          </Link>
        </div>

        {/* Arcade cabinet screen frame */}
        <div className="relative w-full max-w-[660px]">
          {/* Giant fiery PYLKOORS overlapping the top edge of the grid */}
          <PylkoorsArcadeTitle className="-mb-5 sm:-mb-8 px-2" />

          {/* Crisp 4-column Street Fighter II white-bordered grid */}
          {roster.length > 0 ? (
            <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              {roster.map((player, index) => {
                const slotIdx = selected.findIndex(
                  (s) => String(s.id) === String(player.id)
                );
                const isSelected = slotIdx !== -1;
                const lockedOut = isSquadFull && !isSelected && maxPlayers > 1;

                return (
                  <div
                    key={player.id}
                    className={`group relative aspect-square overflow-hidden rounded-xl border-[4px] sm:border-[5px] bg-black transition-all duration-150 ${
                      isSelected
                        ? 'border-amber-400 ring-[3px] ring-red-600 shadow-[0_0_24px_rgba(245,158,11,0.5)] scale-[1.02] z-10'
                        : lockedOut
                        ? 'border-white/45 opacity-45 hover:opacity-75'
                        : 'border-white shadow-[0_6px_18px_rgba(0,0,0,0.85)] hover:border-amber-300 hover:scale-[1.03] hover:z-10'
                    }`}
                  >
                    {/* Main click target toggles player selection */}
                    <button
                      type="button"
                      onClick={() => togglePlayer(player)}
                      aria-pressed={isSelected}
                      aria-label={`${isSelected ? 'Remove' : 'Select'} ${player.username}`}
                      className="block h-full w-full cursor-pointer focus:outline-none"
                    >
                      <img
                        src={String(player.avatar_url || '/avatars/1.jpg')}
                        alt={String(player.username)}
                        className="h-full w-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                      />
                      {/* Bottom scrim with name */}
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/65 to-transparent px-2 pt-5 pb-1.5 text-center">
                        <p className="truncate font-arcade text-sm sm:text-base font-black italic uppercase tracking-wide text-white drop-shadow-[0_2px_4px_rgba(0,0,0,1)]">
                          {player.username}
                        </p>
                      </div>
                    </button>

                    {/* Player slot badge (1P, 2P, ...) */}
                    {isSelected && (
                      <div className="pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-0.5 rounded-sm border-2 border-black bg-amber-400 px-1.5 py-0.5 font-arcade text-xs sm:text-sm font-black italic leading-none text-black shadow">
                        <Check className="h-3 w-3" strokeWidth={4} />
                        {slotIdx + 1}P
                      </div>
                    )}

                    {/* Enlarge & arrow-browse button */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setLightboxIndex(index);
                      }}
                      title={`Enlarge ${player.username}`}
                      aria-label={`Enlarge ${player.username}`}
                      className="absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-md border-2 border-white/85 bg-black/75 text-white opacity-90 transition hover:scale-110 hover:border-amber-400 hover:bg-amber-400 hover:text-black hover:opacity-100 cursor-pointer"
                    >
                      <Maximize2 className="h-3.5 w-3.5" strokeWidth={2.75} />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="relative z-10 rounded-xl border-4 border-dashed border-zinc-700 bg-zinc-950/70 px-6 py-14 text-center">
              <p className="font-arcade text-2xl font-black italic uppercase tracking-wider text-zinc-300">
                No Gooiers Yet
              </p>
              <p className="mt-2 text-xs text-zinc-500">
                Add your first player profile to step up to the board.
              </p>
              <Link
                href="/players"
                className="mt-5 inline-flex items-center gap-2 rounded-lg border-2 border-amber-400 bg-amber-400 px-5 py-2 font-arcade text-base font-black italic uppercase tracking-wider text-black transition hover:brightness-110"
              >
                <UserPlus className="h-4 w-4" />
                Create Gooier
              </Link>
            </div>
          )}

          {/* Giant fiery SELECT GOOIER below the grid */}
          <SelectGooierTitle className="mt-3 sm:mt-4" />
          <p className="mt-1 text-center text-[10px] font-bold uppercase tracking-[0.22em] text-zinc-500">
            Click portrait to pick · Tap expand to enlarge &amp; arrow through
          </p>
        </div>

        {/* Compact Selected Slots Strip */}
        <div className="mt-5 flex w-full max-w-[660px] flex-wrap items-center justify-center gap-2.5">
          {Array.from({ length: maxPlayers }).map((_, i) => {
            const p = selected[i];
            return (
              <button
                key={i}
                type="button"
                disabled={!p}
                onClick={() => {
                  if (p) setSelected((prev) => prev.filter((_, idx) => idx !== i));
                }}
                className={`group flex items-center gap-2 rounded-lg border-2 px-2.5 py-1.5 transition ${
                  p
                    ? 'border-amber-400 bg-zinc-950/90 hover:border-red-500 cursor-pointer'
                    : 'border-zinc-800 bg-zinc-950/40 text-zinc-600 cursor-default'
                }`}
              >
                <span
                  className={`font-arcade text-sm font-black italic ${
                    p ? 'text-amber-400' : 'text-zinc-700'
                  }`}
                >
                  {i + 1}P
                </span>
                {p ? (
                  <>
                    <img
                      src={String(p.avatar_url || '/avatars/1.jpg')}
                      alt=""
                      className="h-7 w-7 rounded border border-white/80 object-cover object-top"
                    />
                    <span className="max-w-[84px] truncate font-arcade text-sm font-black italic uppercase tracking-wide text-white">
                      {p.username}
                    </span>
                    <X className="h-3.5 w-3.5 text-zinc-500 transition group-hover:text-red-400" />
                  </>
                ) : (
                  <span className="text-[10px] font-bold uppercase tracking-widest">
                    Open
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Bottom Actions */}
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3 w-full max-w-[660px]">
          <button
            type="button"
            onClick={onCancel}
            className="order-2 sm:order-1 w-full sm:w-auto rounded-lg border-2 border-zinc-700 bg-zinc-950/90 px-8 py-3 text-xs font-black uppercase tracking-[0.2em] text-zinc-300 transition hover:border-white hover:text-white cursor-pointer"
          >
            Back to Lobby
          </button>
          <button
            type="button"
            disabled={selected.length < minPlayers || isStarting}
            onClick={handleConfirmStart}
            className="order-1 sm:order-2 w-full sm:w-auto rounded-lg border-[3px] border-yellow-300 bg-gradient-to-b from-amber-400 via-orange-500 to-red-600 px-14 py-3 font-arcade text-2xl sm:text-3xl font-black italic uppercase tracking-wider text-black shadow-[0_0_28px_rgba(249,115,22,0.45)] transition hover:brightness-110 active:scale-95 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
          >
            {isStarting
              ? 'Loading...'
              : selected.length === 1
              ? 'Solo Run'
              : 'Start Match'}
          </button>
        </div>
      </div>

      {/* Enlarged Portrait Viewer */}
      <PortraitLightbox
        items={lightboxItems}
        activeIndex={lightboxIndex}
        onChangeIndex={setLightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onAction={(_item, idx) => {
          const target = roster[idx];
          if (target) togglePlayer(target);
        }}
        actionLabel={(item) =>
          item.isSelected
            ? 'Remove Player'
            : isSquadFull && maxPlayers > 1
            ? `Squad Full (${maxPlayers}/${maxPlayers})`
            : 'Pick This Gooier'
        }
        actionDisabled={(item) => !item.isSelected && isSquadFull && maxPlayers > 1}
      />
    </div>
  );
};