'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { UserPlus } from 'lucide-react';
import { ProfileService, type PlayerProfile } from '../lib/services/profileService';
import {
  ARCADE_SELECT_BG,
  ArcadePortraitTile,
  PylkoorsArcadeTitle,
  SelectGooierTitle,
  getFighterSpriteUrl,
} from './ArcadeSelectChrome';
import { PortraitLightbox, type LightboxItem } from './PortraitLightbox';

interface QuickPlayerSelectProps {
  onSelect: (player: PlayerProfile) => void;
}

export const QuickPlayerSelect = ({ onSelect }: QuickPlayerSelectProps) => {
  const [players, setPlayers] = useState<PlayerProfile[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    ProfileService.getPlayers()
      .then((list) => {
        if (!cancelled) setPlayers(list || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const choosePlayer = (player: PlayerProfile) => {
    try {
      localStorage.setItem('pylkoors_player', JSON.stringify(player));
    } catch {}
    onSelect(player);
  };

  const lightboxItems: LightboxItem[] = useMemo(
    () =>
      players.map((p) => ({
        id: String(p.id),
        label: String(p.username),
        imageUrl: String(p.avatar_url || '/avatars/1.jpg'),
        secondaryImageUrl: getFighterSpriteUrl(p.avatar_url),
        subtitle: "Who's Shooting?",
      })),
    [players]
  );

  return (
    <div
      className={`fixed inset-0 z-[100] overflow-y-auto ${ARCADE_SELECT_BG} text-white`}
    >
      <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-3 flex w-full max-w-[660px] items-center justify-between gap-3">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-zinc-400">
            <span className="text-amber-400 font-black">Who&apos;s Shooting?</span>
          </p>
          <Link
            href="/players#new-gooier"
            className="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950/80 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-zinc-200 transition hover:border-amber-400 hover:text-amber-300"
          >
            <UserPlus className="h-3.5 w-3.5" />
            New Player
          </Link>
        </div>

        <div className="relative w-full max-w-[660px]">
          <PylkoorsArcadeTitle className="-mb-5 sm:-mb-8 px-2" />

          {players.length > 0 ? (
            <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              {players.map((p, index) => (
                <ArcadePortraitTile
                  key={p.id}
                  imageUrl={String(p.avatar_url || '/avatars/1.jpg')}
                  alt={String(p.username)}
                  label={String(p.username)}
                  enlargeLabel={`Enlarge ${p.username}`}
                  onSelect={() => choosePlayer(p)}
                  onEnlarge={() => setLightboxIndex(index)}
                />
              ))}
            </div>
          ) : (
            <div className="relative z-10 rounded-xl border-4 border-dashed border-zinc-700 bg-zinc-950/70 px-6 py-14 text-center">
              <p className="font-arcade text-2xl font-black italic uppercase tracking-wider text-zinc-300">
                No Gooiers Yet
              </p>
              <Link
                href="/players#new-gooier"
                className="mt-5 inline-flex items-center gap-2 rounded-lg border-2 border-amber-400 bg-amber-400 px-5 py-2 font-arcade text-base font-black italic uppercase tracking-wider text-black transition hover:brightness-110"
              >
                <UserPlus className="h-4 w-4" />
                Create Gooier
              </Link>
            </div>
          )}

          <SelectGooierTitle className="mt-3 sm:mt-4" />
          <p className="mt-1 text-center text-[10px] font-bold uppercase tracking-[0.22em] text-zinc-500">
            Click portrait to pick · Tap expand to enlarge &amp; arrow through
          </p>
        </div>
      </div>

      <PortraitLightbox
        items={lightboxItems}
        activeIndex={lightboxIndex}
        onChangeIndex={setLightboxIndex}
        onClose={() => setLightboxIndex(null)}
        onAction={(_item, idx) => {
          const target = players[idx];
          if (target) choosePlayer(target);
        }}
        actionLabel={() => 'Select This Gooier'}
      />
    </div>
  );
};