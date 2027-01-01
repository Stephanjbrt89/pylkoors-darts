'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { Maximize2, UserPlus } from 'lucide-react';
import { ProfileService, type PlayerProfile } from '../../lib/services/profileService';
import { PlayerStatsModal } from '../../components/PlayerStatsModal';
import {
  ARCADE_SELECT_BG,
  ArcadePortraitTile,
  PylkoorsArcadeTitle,
  SelectGooierTitle,
  getFighterSpriteUrl,
} from '../../components/ArcadeSelectChrome';
import { PortraitLightbox, type LightboxItem } from '../../components/PortraitLightbox';

const LOCAL_AVATARS = Array.from({ length: 18 }, (_, i) => ({
  id: i + 1,
  label:
    i === 14
      ? 'Gerhard (Fighter 15)'
      : i === 15
        ? 'Dewo (Fighter 16)'
        : i === 16
          ? 'Skaap (Fighter 17)'
          : i === 17
            ? 'Serfie (Fighter 18)'
            : `Fighter ${String(i + 1).padStart(2, '0')}`,
  url: `/avatars/${i + 1}.jpg`,
}));

export default function PlayersPage() {
  const [players, setPlayers] = useState<PlayerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [selectedAvatar, setSelectedAvatar] = useState(LOCAL_AVATARS[0].url);
  const [isAdding, setIsAdding] = useState(false);
  const [selectedPlayerForStats, setSelectedPlayerForStats] = useState<PlayerProfile | null>(null);
  const [activePilotId, setActivePilotId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [rosterLightboxIndex, setRosterLightboxIndex] = useState<number | null>(null);
  const [avatarLightboxIndex, setAvatarLightboxIndex] = useState<number | null>(null);

  const loadPlayers = useCallback(async () => {
    setLoading(true);
    try {
      const list = await ProfileService.getPlayers();
      setPlayers(list || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    try {
      const saved =
        typeof window !== 'undefined' ? localStorage.getItem('pylkoors_player') : null;
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<PlayerProfile>;
        if (parsed?.id) {
          queueMicrotask(() => {
            if (!cancelled) setActivePilotId(String(parsed.id));
          });
        }
      }
    } catch {}

    ProfileService.getPlayers()
      .then((list) => {
        if (!cancelled) setPlayers(list || []);
      })
      .catch((e) => console.error(e))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const addPlayer = async () => {
    if (!name.trim() || isAdding) return;
    setIsAdding(true);
    setStatusMessage(null);
    try {
      const created = await ProfileService.createPlayer(name, selectedAvatar);
      setName('');
      await loadPlayers();
      if (created) {
        setSelectedPlayerForStats(created);
      }
    } catch (err) {
      console.error(err);
      setStatusMessage('Could not create player right now. Please try again.');
    } finally {
      setIsAdding(false);
    }
  };

  const selectPlayer = (player: PlayerProfile) => {
    const safePlayer = {
      id: String(player.id),
      username: String(player.username),
      avatar_url: String(player.avatar_url),
    };
    try {
      localStorage.setItem('pylkoors_player', JSON.stringify(safePlayer));
    } catch (e) {
      console.error(e);
    }
    window.location.href = '/';
  };

  const handleDelete = async (id: string) => {
    setStatusMessage(null);
    try {
      await ProfileService.deletePlayer(String(id));
      setSelectedPlayerForStats(null);
      await loadPlayers();
    } catch {
      setStatusMessage('Could not delete. Active matches might be linked.');
    }
  };

  const rosterLightboxItems: LightboxItem[] = useMemo(
    () =>
      players.map((p) => {
        const isCurrentPilot = activePilotId === String(p.id);
        return {
          id: String(p.id),
          label: String(p.username),
          imageUrl: String(p.avatar_url || '/avatars/1.jpg'),
          secondaryImageUrl: getFighterSpriteUrl(p.avatar_url),
          subtitle: isCurrentPilot ? 'Active pilot on this board' : 'Pylkoors Roster',
          isSelected: isCurrentPilot,
          slotLabel: isCurrentPilot ? '1P' : undefined,
        };
      }),
    [activePilotId, players]
  );

  const avatarLightboxItems: LightboxItem[] = useMemo(
    () =>
      LOCAL_AVATARS.map((avatar) => ({
        id: String(avatar.id),
        label: avatar.label,
        imageUrl: avatar.url,
        secondaryImageUrl: getFighterSpriteUrl(avatar.url),
        subtitle:
          selectedAvatar === avatar.url
            ? 'Currently selected avatar'
            : 'Choose this portrait for your new gooier',
        isSelected: selectedAvatar === avatar.url,
      })),
    [selectedAvatar]
  );

  const selectedAvatarIndex = Math.max(
    0,
    LOCAL_AVATARS.findIndex((a) => a.url === selectedAvatar)
  );

  return (
    <main className={`min-h-screen ${ARCADE_SELECT_BG} text-white px-4 py-6 sm:px-8 sm:py-8 overflow-x-hidden`}>
      <div className="mx-auto flex w-full max-w-4xl flex-col items-center">
        {/* Top bar */}
        <div className="mb-4 flex w-full max-w-[680px] items-center justify-between gap-3">
          <Link
            href="/"
            className="rounded-lg border-2 border-zinc-700 bg-zinc-950/85 px-4 sm:px-5 py-2 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.2em] text-zinc-200 transition hover:border-white hover:text-white"
          >
            Back to Lobby
          </Link>
          <a
            href="#new-gooier"
            className="flex items-center gap-1.5 rounded-lg border-2 border-amber-400/80 bg-zinc-950/85 px-4 py-2 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.18em] text-amber-300 transition hover:bg-amber-400 hover:text-black"
          >
            <UserPlus className="h-3.5 w-3.5" />
            New Gooier
          </a>
        </div>

        {statusMessage && (
          <div className="mb-4 w-full max-w-[680px] rounded-lg border-2 border-red-500/70 bg-red-950/60 px-4 py-2.5 text-center text-xs font-bold text-red-200">
            {statusMessage}
          </div>
        )}

        {/* Section 1: Roster Select (Street Fighter II layout) */}
        <section className="w-full max-w-[680px] mb-16 sm:mb-20">
          <PylkoorsArcadeTitle className="-mb-5 sm:-mb-8 px-2" />

          {loading ? (
            <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-square rounded-xl border-[4px] sm:border-[5px] border-white/25 bg-zinc-900/70 animate-pulse"
                />
              ))}
            </div>
          ) : players.length > 0 ? (
            <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              {players.map((p, index) => {
                const isCurrentPilot = activePilotId === String(p.id);
                return (
                  <ArcadePortraitTile
                    key={p.id}
                    imageUrl={String(p.avatar_url || '/avatars/1.jpg')}
                    alt={String(p.username)}
                    label={String(p.username)}
                    isSelected={isCurrentPilot}
                    badgeText={isCurrentPilot ? '1P' : undefined}
                    enlargeLabel={`Enlarge ${p.username}`}
                    onSelect={() => setSelectedPlayerForStats(p)}
                    onEnlarge={() => setRosterLightboxIndex(index)}
                  />
                );
              })}
            </div>
          ) : (
            <div className="relative z-10 rounded-xl border-4 border-dashed border-zinc-700 bg-zinc-950/75 p-10 text-center">
              <p className="font-arcade text-2xl font-black italic uppercase tracking-wider text-zinc-300">
                No Gooiers in Roster Yet
              </p>
              <p className="mt-2 text-xs text-zinc-500">
                Choose an avatar below, enter your nickname, and hit Join Roster.
              </p>
            </div>
          )}

          <SelectGooierTitle className="mt-3 sm:mt-4" />
          <p className="mt-1 text-center text-[10px] font-bold uppercase tracking-[0.22em] text-zinc-500">
            Click portrait for stats · Tap expand to enlarge &amp; arrow through
          </p>
        </section>

        {/* Section 2: New Gooier Avatar Select (matching Street Fighter II screen) */}
        <section
          id="new-gooier"
          className="w-full max-w-[680px] border-t border-zinc-800/80 pt-12 pb-16 scroll-mt-6"
        >
          <p className="mb-1 text-center text-[11px] font-black uppercase tracking-[0.3em] text-amber-400">
            New Gooier Entry
          </p>

          <PylkoorsArcadeTitle className="-mb-5 sm:-mb-8 px-2" />

          {/* All 17 avatars in crisp 4-column white-bordered arcade grid */}
          <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
            {LOCAL_AVATARS.map((avatar, index) => {
              const isSelected = selectedAvatar === avatar.url;
              return (
                <ArcadePortraitTile
                  key={avatar.id}
                  imageUrl={avatar.url}
                  alt={avatar.label}
                  isSelected={isSelected}
                  badgeText={isSelected ? 'PICK' : undefined}
                  showCheck
                  enlargeLabel={`Enlarge ${avatar.label}`}
                  onSelect={() => {
                    setSelectedAvatar(avatar.url);
                    setAvatarLightboxIndex(index);
                  }}
                  onEnlarge={() => setAvatarLightboxIndex(index)}
                />
              );
            })}
          </div>

          <SelectGooierTitle className="mt-3 sm:mt-4" />
          <p className="mt-1 text-center text-[10px] font-bold uppercase tracking-[0.22em] text-zinc-500">
            Click any portrait to enlarge &amp; use ← / → arrows to browse all {LOCAL_AVATARS.length}
          </p>

          {/* Compact Name & Join Bar */}
          <div className="mt-7 flex flex-col sm:flex-row items-center gap-5 rounded-2xl border-2 border-zinc-800 bg-zinc-950/85 p-5 sm:p-6 shadow-2xl">
            <button
              type="button"
              onClick={() => setAvatarLightboxIndex(selectedAvatarIndex)}
              title="Click to enlarge selected avatar"
              className="group relative h-24 w-24 sm:h-28 sm:w-28 shrink-0 overflow-hidden rounded-xl border-[4px] border-amber-400 ring-2 ring-red-600 bg-black shadow-xl transition hover:scale-105 cursor-pointer"
            >
              <img
                src={selectedAvatar}
                className="h-full w-full object-cover object-top"
                alt="Selected avatar"
              />
              <span className="absolute right-1 bottom-1 flex h-6 w-6 items-center justify-center rounded bg-black/80 text-white border border-white/70 opacity-90 group-hover:bg-amber-400 group-hover:text-black transition">
                <Maximize2 className="h-3 w-3" strokeWidth={2.75} />
              </span>
            </button>

            <div className="flex w-full flex-1 flex-col gap-3">
              <input
                type="text"
                placeholder="NICKNAME"
                value={name}
                onChange={(e) => setName(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addPlayer();
                }}
                maxLength={12}
                className="w-full rounded-xl border-2 border-zinc-700 bg-black px-4 py-3.5 text-center sm:text-left font-arcade text-2xl font-black italic tracking-wider text-white outline-none transition placeholder:text-zinc-700 focus:border-amber-400"
              />
              <button
                type="button"
                onClick={addPlayer}
                disabled={!name.trim() || isAdding}
                className="w-full rounded-xl border-[3px] border-yellow-300 bg-gradient-to-b from-amber-400 via-orange-500 to-red-600 py-3 font-arcade text-2xl font-black italic uppercase tracking-wider text-black shadow-[0_0_24px_rgba(249,115,22,0.4)] transition hover:brightness-110 active:scale-[0.98] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
              >
                {isAdding ? 'Enlisting...' : 'Join Roster'}
              </button>
            </div>
          </div>
        </section>

        {selectedPlayerForStats && (
          <PlayerStatsModal
            player={selectedPlayerForStats}
            onClose={() => setSelectedPlayerForStats(null)}
            onSelect={selectPlayer}
            onDelete={handleDelete}
          />
        )}

        {/* Roster Enlarged Portrait Viewer */}
        <PortraitLightbox
          items={rosterLightboxItems}
          activeIndex={rosterLightboxIndex}
          onChangeIndex={setRosterLightboxIndex}
          onClose={() => setRosterLightboxIndex(null)}
          onAction={(_item, idx) => {
            const target = players[idx];
            setRosterLightboxIndex(null);
            if (target) setSelectedPlayerForStats(target);
          }}
          actionLabel={() => 'Inspect Stats & Deploy'}
        />

        {/* Avatar Enlarged Portrait Viewer */}
        <PortraitLightbox
          items={avatarLightboxItems}
          activeIndex={avatarLightboxIndex}
          onChangeIndex={setAvatarLightboxIndex}
          onClose={() => setAvatarLightboxIndex(null)}
          onAction={(_item, idx) => {
            const chosen = LOCAL_AVATARS[idx];
            if (chosen) setSelectedAvatar(chosen.url);
            setAvatarLightboxIndex(null);
          }}
          actionLabel={(item) =>
            item.isSelected ? 'Keep This Avatar' : 'Use This Avatar'
          }
        />
      </div>
    </main>
  );
}