'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Check,
  Lock,
  LockOpen,
  Music,
  RotateCcw,
  SkipForward,
  Undo2,
  Volume2,
  VolumeX,
  Home,
} from 'lucide-react';
import { SquadSelect } from '@/components/SquadSelect';
import { ArcadeNumpad } from '@/components/ArcadeNumpad';
import { AutodartsStatusBadge } from '@/components/AutodartsStatusBadge';
import { VisitDartsBar } from '@/components/VisitDartsBar';
import { NewRecordModal, type BrokenRecordEntry } from '@/components/NewRecordModal';
import { BankJobLogo } from '@/components/BankJobLogo';
import { BankJobWheel } from '@/components/BankJobWheel';
import { SoundService } from '@/lib/services/soundService';
import {
  BANK_JOB_CODE_COUNT,
  BANK_JOB_DIFFICULTIES,
  BankJobEngine,
  formatBankJobClock,
  getActiveTimeRemainingMs,
  getActiveVault,
  getBattleStandings,
  getUnlockedCount,
  type BankJobDifficulty,
  type BankJobMode,
  type BankJobPlayerInput,
  type BankJobState,
} from '@/lib/engines/bankJob';
import { BankJobAudio } from '@/lib/services/bankJobAudio';
import { ArcadeService } from '@/lib/services/arcadeService';
import { MatchService } from '@/lib/services/matchService';
import { StatsService } from '@/lib/services/statsService';
import { useAutodarts } from '@/lib/hooks/useAutodarts';
import { useTurnHold } from '@/lib/hooks/useTurnHold';
import type { PlayerProfile } from '@/lib/services/profileService';

type ScreenStep = 'SQUAD' | 'SETUP' | 'PLAY';

export default function BankJobPage() {
  const router = useRouter();

  const [screen, setScreen] = useState<ScreenStep>('SQUAD');
  const [selectedSquad, setSelectedSquad] = useState<BankJobPlayerInput[]>([]);
  const [mode, setMode] = useState<BankJobMode>('COLLAB');
  const [difficulty, setDifficulty] = useState<BankJobDifficulty>('EASY');

  const [matchId, setMatchId] = useState<string | null>(null);
  const [gameState, setGameState] = useState<BankJobState | null>(null);
  const [history, setHistory] = useState<BankJobState[]>([]);

  const [musicOn, setMusicOn] = useState(false);
  const [effectsOn, setEffectsOn] = useState(true);
  const [bannerText, setBannerText] = useState<{ label: string; tone: 'gold' | 'green' | 'red' } | null>(null);
  const [wheelSpinKey, setWheelSpinKey] = useState(0);
  const [crackedCodeFlash, setCrackedCodeFlash] = useState<number | null>(null);
  const [recordData, setRecordData] = useState<{
    type: string;
    value: number;
    name: string;
    extraRecords: BrokenRecordEntry[];
  } | null>(null);

  const gameStateRef = useRef<BankJobState | null>(null);
  const matchIdRef = useRef<string | null>(null);
  const effectsOnRef = useRef(effectsOn);
  const lastUrgentSecondRef = useRef<number | null>(null);
  const finalizedMatchRef = useRef<string | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    effectsOnRef.current = effectsOn;
  }, [effectsOn]);

  const syncGameState = useCallback((next: BankJobState | null) => {
    gameStateRef.current = next;
    setGameState(next);
  }, []);

  const showBanner = useCallback(
    (label: string, tone: 'gold' | 'green' | 'red', durationMs = 1700) => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      setBannerText({ label, tone });
      bannerTimerRef.current = setTimeout(() => {
        setBannerText(null);
      }, durationMs);
    },
    []
  );

  // Stop background music & timers on unmount
  useEffect(() => {
    return () => {
      BankJobAudio.stopMusic();
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, []);

  // Sync optional heist music loop
  useEffect(() => {
    if (musicOn && screen === 'PLAY' && gameState?.phase === 'PLAY') {
      BankJobAudio.startMusic();
    } else {
      BankJobAudio.stopMusic();
    }
  }, [musicOn, screen, gameState?.phase]);

  const finalizeVictoryOrBust = useCallback(async (finishedState: BankJobState) => {
    const activeMatchId = matchIdRef.current;
    if (!activeMatchId || finalizedMatchRef.current === activeMatchId) return;
    finalizedMatchRef.current = activeMatchId;

    BankJobAudio.stopMusic();

    const diffModeKey = `ARCADE_BANK_JOB_${finishedState.difficulty}`;
    const diffLabel = BANK_JOB_DIFFICULTIES[finishedState.difficulty].label;
    const broken: Array<{ type: string; value: number; name: string; label: string }> = [];

    // Find highest single code cracked across the vault(s)
    let bestCode = 0;
    let bestCodePlayerId: string | null = null;
    let bestCodePlayerName = '';
    const vaultsToScan =
      finishedState.mode === 'COLLAB'
        ? [finishedState.sharedVault]
        : finishedState.players.map((p) => p.vault);

    for (const vault of vaultsToScan) {
      for (const lock of vault.codes) {
        if (lock.unlocked && lock.value > bestCode) {
          bestCode = lock.value;
          bestCodePlayerId = lock.unlockedById ?? finishedState.players[0]?.id ?? null;
          bestCodePlayerName = lock.unlockedByName ?? finishedState.players[0]?.username ?? 'CREW';
        }
      }
    }

    if (finishedState.phase === 'VICTORY') {
      if (effectsOnRef.current) BankJobAudio.playVaultOpen();
      const winner =
        finishedState.players.find((p) => p.id === finishedState.winnerId) ??
        finishedState.players[0];
      if (winner) {
        await MatchService.finishMatch(activeMatchId, winner.id);
        const ownerName =
          finishedState.mode === 'COLLAB' && finishedState.players.length > 1
            ? 'CREW'
            : winner.username;

        const elapsedMs =
          finishedState.mode === 'COLLAB'
            ? finishedState.timeLimitMs - finishedState.sharedTimeRemainingMs
            : finishedState.timeLimitMs - winner.timeRemainingMs;
        const heistSeconds = Math.max(1, Math.round(elapsedMs / 1000));
        const dartsUsed =
          finishedState.mode === 'COLLAB'
            ? finishedState.totalTeamDarts
            : winner.totalDartsThrown;

        try {
          const fastestBroken = await StatsService.updateRecord(
            diffModeKey,
            'FASTEST_HEIST',
            winner.id,
            heistSeconds,
            activeMatchId
          );
          if (fastestBroken) {
            broken.push({
              type: 'FASTEST_HEIST',
              value: heistSeconds,
              name: ownerName,
              label: `Fastest Heist (${diffLabel})`,
            });
          }
        } catch {}

        try {
          const dartsBroken = await StatsService.updateRecord(
            diffModeKey,
            'FEWEST_DARTS',
            winner.id,
            dartsUsed,
            activeMatchId
          );
          if (dartsBroken) {
            broken.push({
              type: 'FEWEST_DARTS',
              value: dartsUsed,
              name: ownerName,
              label: `Fewest Darts (${diffLabel})`,
            });
          }
        } catch {}
      }
    } else if (finishedState.phase === 'BUSTED') {
      if (effectsOnRef.current) BankJobAudio.playSiren();
      if (finishedState.winnerId) {
        await MatchService.finishMatch(activeMatchId, finishedState.winnerId);
      }
    }

    if (bestCode > 0 && bestCodePlayerId) {
      try {
        const codeBroken = await StatsService.updateRecord(
          'ARCADE_BANK_JOB',
          'HIGHEST_CODE',
          bestCodePlayerId,
          bestCode,
          activeMatchId
        );
        if (codeBroken) {
          broken.push({
            type: 'HIGHEST_CODE',
            value: bestCode,
            name: bestCodePlayerName,
            label: 'Highest Code',
          });
        }
      } catch {}
    }

    if (broken.length > 0) {
      if (effectsOnRef.current) SoundService.play('record');
      const [primary, ...rest] = broken;
      setRecordData({
        type: primary.type,
        value: primary.value,
        name: primary.name,
        extraRecords: rest.map((r) => ({ type: r.type, value: r.value, label: r.label })),
      });
    }

    await ArcadeService.saveGameState(activeMatchId, finishedState);
  }, []);

  const advanceTurn = useCallback(() => {
    const current = gameStateRef.current;
    const activeMatchId = matchIdRef.current;
    if (!current || current.phase !== 'PLAY') return;

    const nextState = BankJobEngine.endTurn(current);
    syncGameState(nextState);
    lastUrgentSecondRef.current = null;
    if (activeMatchId) {
      void ArcadeService.saveGameState(activeMatchId, nextState);
    }
    if (nextState.phase !== 'PLAY') {
      void finalizeVictoryOrBust(nextState);
    }
  }, [finalizeVictoryOrBust, syncGameState]);

  const {
    isHoldingTurn,
    isHoldingRef,
    markTurnComplete,
    cancelTurnHold,
    requestTakeoutAdvance,
    advanceImmediately,
  } = useTurnHold(() => {
    advanceTurn();
  });

  // High-precision delta countdown timer (pauses cleanly on Battle takeout hold)
  useEffect(() => {
    if (screen !== 'PLAY' || !gameState || gameState.phase !== 'PLAY') return;

    let lastTick = Date.now();
    const interval = setInterval(() => {
      const now = Date.now();
      const delta = Math.min(250, now - lastTick);
      lastTick = now;

      const current = gameStateRef.current;
      if (!current || current.phase !== 'PLAY') return;

      const nextState = BankJobEngine.tick(current, delta);
      if (nextState === current) return;

      const remaining = getActiveTimeRemainingMs(nextState);
      const secLeft = Math.ceil(remaining / 1000);
      if (
        effectsOnRef.current &&
        secLeft > 0 &&
        secLeft <= 10 &&
        lastUrgentSecondRef.current !== secLeft &&
        !(nextState.mode === 'BATTLE' && nextState.visitComplete)
      ) {
        lastUrgentSecondRef.current = secLeft;
        BankJobAudio.playUrgentTick();
      }

      if (
        nextState.lastEvent?.type === 'TIME_OUT_PLAYER' &&
        nextState.lastEvent.id !== current.lastEvent?.id
      ) {
        if (effectsOnRef.current) BankJobAudio.playBust();
        const timedOutId = nextState.lastEvent.playerId;
        const timedOutPlayer = nextState.players.find((p) => p.id === timedOutId);
        showBanner(
          timedOutPlayer ? `${timedOutPlayer.username} out of time!` : 'Time up — next player!',
          'red',
          2200
        );
        if (nextState.visitComplete) {
          markTurnComplete();
        }
      }

      syncGameState(nextState);

      if (nextState.phase !== 'PLAY') {
        void finalizeVictoryOrBust(nextState);
      }
    }, 100);

    return () => clearInterval(interval);
  }, [finalizeVictoryOrBust, gameState?.phase, markTurnComplete, screen, showBanner, syncGameState]);

  const handleSquadConfirmed = (players: PlayerProfile[]) => {
    const cleaned: BankJobPlayerInput[] = players.map((p) => ({
      id: String(p.id),
      username: String(p.username),
      avatar_url: String(p.avatar_url || '/avatars/1.jpg'),
    }));
    setSelectedSquad(cleaned);
    if (cleaned.length < 2) {
      setMode('COLLAB');
    }
    setScreen('SETUP');
  };

  const startHeist = async (
    targetPlayers = selectedSquad,
    targetMode = mode,
    targetDifficulty = difficulty
  ) => {
    BankJobAudio.unlock();
    cancelTurnHold();
    finalizedMatchRef.current = null;
    lastUrgentSecondRef.current = null;
    setHistory([]);
    setRecordData(null);
    setBannerText(null);
    setCrackedCodeFlash(null);

    const effectiveMode: BankJobMode = targetPlayers.length < 2 ? 'COLLAB' : targetMode;
    const initialState = BankJobEngine.createInitialState(
      targetPlayers,
      effectiveMode,
      targetDifficulty
    );
    syncGameState(initialState);
    setScreen('PLAY');

    try {
      const id = await ArcadeService.createMultiplayerMatch(
        'ARCADE_BANK_JOB',
        targetPlayers.map((p) => p.id)
      );
      matchIdRef.current = id;
      setMatchId(id);
      await ArcadeService.saveGameState(id, initialState);
    } catch (err) {
      console.error('Bank Job match creation error:', err);
    }
  };

  const handleThrow = async (score: number, multiplier: number, label: string) => {
    const current = gameStateRef.current;
    if (
      !current ||
      current.phase !== 'PLAY' ||
      current.visitComplete ||
      isHoldingRef.current ||
      current.dartsThrownThisVisit.length >= 3
    ) {
      return;
    }

    BankJobAudio.unlock();
    setHistory((prev) => [...prev.slice(-29), current]);

    const nextState = BankJobEngine.handleThrow(current, {
      score,
      multiplier,
      raw: label,
    });
    syncGameState(nextState);

    const event = nextState.lastEvent;
    const isNewEvent = event && event.id !== current.lastEvent?.id;

    if (isNewEvent && event.type === 'CODE_CRACKED') {
      if (effectsOnRef.current) BankJobAudio.playCodeCrack();
      setWheelSpinKey((k) => k + 1);
      setCrackedCodeFlash(event.codeIndex);
      setTimeout(() => {
        setCrackedCodeFlash((prev) => (prev === event.codeIndex ? null : prev));
      }, 900);
      showBanner(`Code ${event.codeIndex + 1} cracked!`, 'green', 1600);
    } else if (isNewEvent && event.type === 'BUST') {
      if (effectsOnRef.current) BankJobAudio.playBust();
      showBanner('Bust — turn over!', 'red', 1800);
    } else if (nextState.phase === 'PLAY') {
      if (effectsOnRef.current) BankJobAudio.playDartHit();
    }

    if (nextState.phase !== 'PLAY') {
      void finalizeVictoryOrBust(nextState);
    } else if (nextState.visitComplete) {
      markTurnComplete();
    }

    const activeMatchId = matchIdRef.current;
    if (activeMatchId) {
      await ArcadeService.saveGameState(activeMatchId, nextState);
    }
  };

  const handleUndo = () => {
    const current = gameStateRef.current;
    if (!current || history.length === 0) return;

    cancelTurnHold();
    const prevSnapshot = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    const restored = BankJobEngine.restoreWithLiveClocks(prevSnapshot, current);
    syncGameState(restored);
    setBannerText(null);
    const activeMatchId = matchIdRef.current;
    if (activeMatchId) {
      void ArcadeService.saveGameState(activeMatchId, restored);
    }
  };

  const handleNext = () => {
    const current = gameStateRef.current;
    if (!current || current.phase !== 'PLAY') return;
    advanceImmediately();
  };

  useAutodarts({
    enabled: screen === 'PLAY' && gameState?.phase === 'PLAY',
    matchId: matchId || undefined,
    onThrow: (dart) => {
      const current = gameStateRef.current;
      if (
        current &&
        current.phase === 'PLAY' &&
        !current.visitComplete &&
        !isHoldingRef.current &&
        current.dartsThrownThisVisit.length < 3
      ) {
        void handleThrow(dart.score, dart.multiplier, dart.raw);
      }
    },
    onTakeout: () => {
      const current = gameStateRef.current;
      if (current && current.phase === 'PLAY' && current.dartsThrownThisVisit.length > 0) {
        requestTakeoutAdvance();
      }
    },
    onReset: () => {
      handleUndo();
    },
  });

  // Step 1: Shared PYLKOORS / SELECT GOOIER player select
  if (screen === 'SQUAD') {
    return (
      <SquadSelect
        gameName="Bank Job"
        minPlayers={1}
        maxPlayers={4}
        onStart={handleSquadConfirmed}
        onCancel={() => router.push('/')}
      />
    );
  }

  // Step 2: Choose the Job (Mode + Difficulty Setup over closed vault)
  if (screen === 'SETUP' || !gameState) {
    const canBattle = selectedSquad.length >= 2;
    return (
      <main className="relative min-h-screen w-full overflow-hidden bg-[#060608] text-white flex flex-col">
        {/* Closed Vault Backdrop */}
        <div
          className="fixed inset-0 bg-cover bg-center bg-no-repeat"
          style={{ backgroundImage: "url('/vault/closed.jpg')" }}
          aria-hidden="true"
        />
        <div
          className="fixed inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,0.52)_0%,rgba(0,0,0,0.86)_100%)]"
          aria-hidden="true"
        />

        <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6">
          <div className="w-full max-w-2xl flex flex-col items-center">
            <BankJobLogo className="mb-5" />

            {/* Choose the Job (Collab vs Battle) */}
            <div className="w-full mb-5">
              <div className="flex items-center gap-3 mb-2.5">
                <span className="h-px flex-1 bg-amber-400/50" />
                <span className="font-arcade text-sm sm:text-base font-black uppercase tracking-[0.26em] text-amber-300">
                  Choose the Job
                </span>
                <span className="h-px flex-1 bg-amber-400/50" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMode('COLLAB')}
                  className={`rounded-xl border-2 px-5 py-4 text-left transition cursor-pointer ${
                    mode === 'COLLAB'
                      ? 'border-amber-400 bg-amber-950/55 shadow-[0_0_26px_rgba(245,158,11,0.38)]'
                      : 'border-amber-500/35 bg-black/70 hover:border-amber-400/75'
                  }`}
                >
                  <p className="font-arcade text-3xl font-black italic uppercase tracking-wider text-white leading-none">
                    Collab
                  </p>
                  <p className="mt-1.5 text-xs font-medium text-amber-100/80">
                    One vault, one clock. Crack it together.
                  </p>
                </button>

                <button
                  type="button"
                  disabled={!canBattle}
                  onClick={() => setMode('BATTLE')}
                  className={`rounded-xl border-2 px-5 py-4 text-left transition ${
                    !canBattle
                      ? 'border-zinc-700/60 bg-black/50 opacity-50 cursor-not-allowed'
                      : mode === 'BATTLE'
                      ? 'border-amber-400 bg-amber-950/55 shadow-[0_0_26px_rgba(245,158,11,0.38)] cursor-pointer'
                      : 'border-amber-500/35 bg-black/70 hover:border-amber-400/75 cursor-pointer'
                  }`}
                >
                  <p className="font-arcade text-3xl font-black italic uppercase tracking-wider text-white leading-none">
                    Battle
                  </p>
                  <p className="mt-1.5 text-xs font-medium text-amber-100/80">
                    {canBattle
                      ? 'A vault and chess clock each. Fastest wins.'
                      : 'Pick 2 or more players to race head-to-head.'}
                  </p>
                </button>
              </div>
            </div>

            {/* Security Level (Easy / Medium / Hard) */}
            <div className="w-full mb-5">
              <div className="flex items-center gap-3 mb-2.5">
                <span className="h-px flex-1 bg-amber-400/50" />
                <span className="font-arcade text-sm sm:text-base font-black uppercase tracking-[0.26em] text-amber-300">
                  Security Level
                </span>
                <span className="h-px flex-1 bg-amber-400/50" />
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {(['EASY', 'MEDIUM', 'HARD'] as BankJobDifficulty[]).map((diffKey) => {
                  const cfg = BANK_JOB_DIFFICULTIES[diffKey];
                  const active = difficulty === diffKey;
                  return (
                    <button
                      key={diffKey}
                      type="button"
                      onClick={() => setDifficulty(diffKey)}
                      className={`rounded-xl border-2 px-3 py-3.5 text-center transition cursor-pointer ${
                        active
                          ? 'border-amber-400 bg-amber-950/55 shadow-[0_0_22px_rgba(245,158,11,0.35)]'
                          : 'border-amber-500/35 bg-black/70 hover:border-amber-400/75'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-center gap-1 text-amber-400">
                        {Array.from({ length: cfg.locks }).map((_, i) => (
                          <Lock key={i} className="h-4 w-4" strokeWidth={2.5} />
                        ))}
                      </div>
                      <p className="font-arcade text-2xl font-black italic uppercase tracking-wider text-white leading-none">
                        {cfg.label}
                      </p>
                      <p className="mt-1 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/75 tabular-nums">
                        {cfg.rangeLabel}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <p className="mb-4 text-center text-xs font-semibold tracking-wide text-zinc-200/90">
              5 codes to crack · 5 minutes on the clock · exact sum per code
            </p>

            <button
              type="button"
              onClick={() => void startHeist()}
              className="w-full max-w-sm rounded-xl border-2 border-yellow-200 bg-gradient-to-b from-amber-300 via-amber-500 to-amber-700 px-8 py-4 font-arcade text-3xl font-black italic uppercase tracking-wider text-black shadow-[0_0_32px_rgba(245,158,11,0.5)] transition hover:brightness-110 active:scale-[0.98] cursor-pointer"
            >
              Crack the Vault
            </button>

            <div className="mt-5 flex items-center gap-4">
              <button
                type="button"
                onClick={() => setScreen('SQUAD')}
                className="rounded-lg border border-white/25 bg-black/65 px-4 py-2 text-xs font-bold uppercase tracking-wider text-zinc-200 transition hover:border-amber-400 hover:text-white cursor-pointer"
              >
                Change Crew ({selectedSquad.length})
              </button>
              <Link
                href="/"
                className="rounded-lg border border-white/25 bg-black/65 px-4 py-2 text-xs font-bold uppercase tracking-wider text-zinc-200 transition hover:border-amber-400 hover:text-white"
              >
                Back to Lobby
              </Link>
            </div>
          </div>
        </div>
      </main>
    );
  }

  // Step 3: Live Heist, Victory (Open Vault), or Busted (Time Up)
  const activePlayer = gameState.players[gameState.currentTurnIndex] ?? gameState.players[0];
  const activeVault = getActiveVault(gameState);
  const currentCode =
    activeVault.codes[activeVault.currentCodeIndex] ?? activeVault.codes[activeVault.codes.length - 1];
  const activeTimeMs = getActiveTimeRemainingMs(gameState);
  const isUrgentTime = activeTimeMs <= 30_000 && gameState.phase === 'PLAY';
  const needPoints = currentCode ? Math.max(0, currentCode.value - activeVault.codePointsScored) : 0;
  const lastVisitDart = gameState.dartsThrownThisVisit[gameState.dartsThrownThisVisit.length - 1];
  const visitBusted = lastVisitDart?.outcome === 'BUST';
  const awaitingTakeout = gameState.phase === 'PLAY' && (isHoldingTurn || gameState.visitComplete);
  const battleStandings = getBattleStandings(gameState);
  const winnerPlayer =
    gameState.players.find((p) => p.id === gameState.winnerId) ?? battleStandings[0];

  const isVictory = gameState.phase === 'VICTORY';
  const isBusted = gameState.phase === 'BUSTED';
  const statusPill = bannerText
    ? bannerText
    : awaitingTakeout
    ? { label: 'Pull darts — next player', tone: 'gold' as const }
    : { label: `${activePlayer.username} · Your turn`, tone: 'gold' as const };

  return (
    <main className="relative min-h-screen w-full overflow-hidden bg-[#060608] text-white flex flex-col">
      {/* Dynamic Closed / Open Vault Backdrop */}
      <div
        className={`fixed inset-0 bg-cover bg-center bg-no-repeat transition-opacity duration-700 ${
          isVictory ? 'opacity-0' : 'opacity-100'
        }`}
        style={{ backgroundImage: "url('/vault/closed.jpg')" }}
        aria-hidden="true"
      />
      <div
        className={`fixed inset-0 bg-cover bg-center bg-no-repeat transition-opacity duration-700 ${
          isVictory ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ backgroundImage: "url('/vault/open.jpg')" }}
        aria-hidden="true"
      />

      {/* Measured scrim for crisp legibility */}
      <div
        className={`fixed inset-0 transition-colors duration-500 ${
          isBusted
            ? 'bg-red-950/55'
            : isVictory
            ? 'bg-black/25'
            : 'bg-black/38'
        }`}
        aria-hidden="true"
      />

      {/* Top subtle Autodarts badge */}
      <div className="fixed top-3 right-3 sm:top-4 sm:right-5 z-30">
        <AutodartsStatusBadge />
      </div>

      {/* Main Active Game Canvas */}
      <div className="relative z-10 flex flex-1 flex-col items-center justify-start gap-3 px-3 pt-3 pb-20 sm:px-5 sm:pt-4 lg:px-7">
        {/* Top-Center 3-Dart Placeholder Bar (Matches All Other Games) */}
        <div
          className={`w-full max-w-[1440px] flex justify-center shrink-0 transition-opacity duration-300 ${
            isVictory || isBusted ? 'opacity-15 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div className="w-full max-w-[560px]">
            <VisitDartsBar
              darts={gameState.dartsThrownThisVisit.map((d) => d.dart)}
              showTotal={true}
              canUndo={history.length > 0}
              onUndoLast={handleUndo}
              awaitingTakeout={awaitingTakeout}
              onNextTurn={handleNext}
              compact
            />
          </div>
        </div>

        <div
          className={`w-full max-w-[1440px] flex-1 grid grid-cols-1 lg:grid-cols-[235px_1fr_280px] gap-4 lg:gap-6 items-center transition-opacity duration-300 ${
            isVictory || isBusted ? 'opacity-15 pointer-events-none' : 'opacity-100'
          }`}
        >
          {/* LEFT PANEL: CREW */}
          <aside className="order-2 lg:order-1 flex flex-col gap-2.5 self-start lg:self-center">
            <p className="font-arcade text-sm font-black uppercase tracking-[0.26em] text-amber-300 px-1">
              Crew · {gameState.mode === 'COLLAB' ? 'Shared Vault' : 'Head to Head'}
            </p>
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
              {gameState.players.map((p, idx) => {
                const isActive = idx === gameState.currentTurnIndex && gameState.phase === 'PLAY';
                const pUnlocked = getUnlockedCount(p.vault);
                const pClockUrgent = p.timeRemainingMs <= 30_000;
                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border-2 px-3 py-2.5 backdrop-blur-md transition ${
                      isActive
                        ? 'border-amber-400 bg-black/80 shadow-[0_0_20px_rgba(245,158,11,0.35)]'
                        : p.isTimedOut
                        ? 'border-red-500/45 bg-red-950/40 opacity-70'
                        : 'border-amber-500/25 bg-black/65'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <img
                        src={p.avatar_url}
                        alt={p.username}
                        className={`h-9 w-9 rounded-lg border-2 object-cover object-top bg-black shrink-0 ${
                          isActive ? 'border-amber-400' : 'border-white/40'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <p className="truncate font-arcade text-lg font-black italic uppercase tracking-wide text-white leading-none">
                            {p.username}
                          </p>
                          {gameState.mode === 'BATTLE' && (
                            <span
                              className={`font-arcade text-base font-black tabular-nums leading-none shrink-0 ${
                                p.isTimedOut || pClockUrgent ? 'text-red-400' : 'text-amber-200'
                              }`}
                            >
                              {formatBankJobClock(p.timeRemainingMs)}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 tabular-nums">
                          {p.isTimedOut
                            ? 'Out of time'
                            : isActive
                            ? 'At the board'
                            : gameState.mode === 'BATTLE'
                            ? `${pUnlocked}/${BANK_JOB_CODE_COUNT} cracked`
                            : `${p.codesCrackedCount} cracked`}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>

          {/* CENTER STAGE: LOGO + 5 BRASS CODE LOCKS + WHEEL */}
          <section className="order-1 lg:order-2 flex flex-col items-center justify-center gap-4 sm:gap-5">
            <BankJobLogo compact />

            {/* 5 Brass Code Lock Boxes */}
            <div className="w-full max-w-[660px] rounded-2xl border-2 border-amber-500/60 bg-black/78 p-2.5 sm:p-3.5 shadow-[0_14px_40px_rgba(0,0,0,0.9)] backdrop-blur-md">
              <div className="grid grid-cols-5 gap-2 sm:gap-2.5">
                {activeVault.codes.map((lock, idx) => {
                  const isCurrent = idx === activeVault.currentCodeIndex && !lock.unlocked;
                  const justCracked = crackedCodeFlash === idx;
                  return (
                    <div
                      key={`${lock.index}-${lock.value}`}
                      className={`relative flex aspect-[4/5] flex-col items-center justify-center rounded-xl border-2 transition-all duration-200 ${
                        justCracked
                          ? 'border-emerald-300 bg-emerald-500/35 text-emerald-100 shadow-[0_0_28px_rgba(34,197,94,0.65)] animate-lock-crack'
                          : lock.unlocked
                          ? 'border-emerald-400/75 bg-emerald-950/60 text-emerald-300'
                          : isCurrent && visitBusted
                          ? 'border-red-400 bg-red-950/65 text-red-200 shadow-[0_0_24px_rgba(239,68,68,0.5)] animate-arena-shake-light'
                          : isCurrent
                          ? 'border-amber-300 bg-amber-950/45 text-white shadow-[0_0_24px_rgba(251,191,36,0.45)]'
                          : 'border-amber-500/25 bg-zinc-950/80 text-amber-200/45'
                      }`}
                    >
                      <span className="font-arcade text-3xl sm:text-5xl font-black tabular-nums leading-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
                        {lock.value}
                      </span>
                      <span className="mt-2">
                        {lock.unlocked ? (
                          <Check className="h-5 w-5 text-emerald-300" strokeWidth={3.5} />
                        ) : (
                          <Lock
                            className={`h-4 w-4 sm:h-5 sm:w-5 ${
                              isCurrent ? 'text-amber-300' : 'text-amber-500/50'
                            }`}
                            strokeWidth={2.5}
                          />
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Spoked Brass Vault Wheel */}
            <BankJobWheel
              unlocked={activeVault.codes.every((c) => c.unlocked)}
              spinKey={wheelSpinKey}
              alert={visitBusted}
            />

            {/* Status Banner */}
            <div
              className={`rounded-xl border-2 px-6 py-2 font-arcade text-xl sm:text-2xl font-black italic uppercase tracking-wider shadow-xl transition-colors ${
                statusPill.tone === 'green'
                  ? 'border-emerald-300 bg-emerald-950/85 text-emerald-300 shadow-[0_0_24px_rgba(34,197,94,0.4)]'
                  : statusPill.tone === 'red'
                  ? 'border-red-400 bg-red-950/85 text-red-200 shadow-[0_0_24px_rgba(239,68,68,0.4)]'
                  : 'border-amber-400/80 bg-black/80 text-amber-200'
              }`}
            >
              {statusPill.label}
            </div>
          </section>

          {/* RIGHT PANEL: CLOCK + ACTIVE DART CARD */}
          <aside className="order-3 flex flex-col gap-3 self-start lg:self-center">
            {/* Time Left Card */}
            <div
              className={`rounded-2xl border-2 px-5 py-4 text-center backdrop-blur-md shadow-2xl transition-colors ${
                isUrgentTime
                  ? 'border-red-500 bg-red-950/75 shadow-[0_0_28px_rgba(239,68,68,0.45)]'
                  : 'border-amber-500/60 bg-black/78'
              }`}
            >
              <p className="font-arcade text-xs font-black uppercase tracking-[0.26em] text-amber-300">
                {gameState.mode === 'BATTLE' ? `${activePlayer.username} Clock` : 'Time Left'}
              </p>
              <p
                className={`mt-1 font-arcade text-6xl font-black tabular-nums leading-none ${
                  isUrgentTime ? 'text-red-300 animate-pulse' : 'text-amber-50'
                }`}
              >
                {formatBankJobClock(activeTimeMs)}
              </p>
              {gameState.mode === 'BATTLE' && awaitingTakeout && (
                <p className="mt-1 text-[10px] font-bold uppercase tracking-widest text-amber-300/85">
                  Clock Paused
                </p>
              )}
            </div>

            {/* Active Player Target & 3 Darts Card */}
            <div className="rounded-2xl border-2 border-amber-500/60 bg-black/80 px-4 py-4 text-center backdrop-blur-md shadow-2xl">
              <p className="font-arcade text-2xl font-black italic uppercase tracking-wide text-amber-300 leading-none truncate">
                {activePlayer.username}
              </p>
              <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.24em] text-zinc-400 tabular-nums">
                Code {Math.min(activeVault.currentCodeIndex + 1, BANK_JOB_CODE_COUNT)} of{' '}
                {BANK_JOB_CODE_COUNT}
              </p>
              <p className="mt-1 font-arcade text-5xl font-black tabular-nums leading-none text-white">
                {currentCode?.value ?? 0}
              </p>

              {/* Dart 1 / 2 / 3 slots */}
              <div className="mt-3.5 grid grid-cols-3 gap-2">
                {[0, 1, 2].map((slotIdx) => {
                  const thrown = gameState.dartsThrownThisVisit[slotIdx];
                  const isNextSlot =
                    !thrown &&
                    !awaitingTakeout &&
                    slotIdx === gameState.dartsThrownThisVisit.length;
                  return (
                    <div
                      key={slotIdx}
                      className={`flex flex-col items-center justify-center rounded-lg border-2 py-2.5 tabular-nums ${
                        thrown?.outcome === 'CRACKED'
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                          : thrown?.outcome === 'BUST'
                          ? 'border-red-400 bg-red-500/20 text-red-300'
                          : thrown
                          ? 'border-amber-400/75 bg-amber-950/35 text-white'
                          : isNextSlot
                          ? 'border-amber-400 bg-zinc-950/85 text-amber-300'
                          : 'border-zinc-700/70 bg-zinc-950/60 text-zinc-600'
                      }`}
                    >
                      <span className="text-[9px] font-bold uppercase tracking-wider opacity-80">
                        Dart {slotIdx + 1}
                      </span>
                      <span className="mt-0.5 font-arcade text-2xl font-black leading-none">
                        {thrown ? thrown.points : '–'}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="mt-3.5 grid grid-cols-2 gap-2 border-t border-white/10 pt-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                    Total
                  </p>
                  <p className="font-arcade text-3xl font-black tabular-nums leading-none text-white">
                    {activeVault.codePointsScored}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                    Need
                  </p>
                  <p
                    className={`font-arcade text-3xl font-black tabular-nums leading-none ${
                      visitBusted
                        ? 'text-red-400'
                        : lastVisitDart?.outcome === 'CRACKED' && activeVault.codePointsScored === 0
                        ? 'text-emerald-400'
                        : 'text-emerald-300'
                    }`}
                  >
                    {visitBusted
                      ? 'Bust!'
                      : lastVisitDart?.outcome === 'CRACKED' && activeVault.codePointsScored === 0
                      ? 'Open!'
                      : needPoints}
                  </p>
                </div>
              </div>

              <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300/70">
                {gameState.mode === 'COLLAB' ? 'Collab' : 'Battle'} ·{' '}
                {BANK_JOB_DIFFICULTIES[gameState.difficulty].label}
              </p>
            </div>
          </aside>
        </div>
      </div>

      {/* VICTORY OVERLAY: WIDE-OPEN GOLDEN VAULT */}
      {isVictory && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center p-4 sm:p-6 pointer-events-none">
          {/* Radiant rotating sunbeams + floating gold icon */}
          <div className="absolute inset-0 flex items-center justify-center overflow-hidden opacity-35">
            <div className="w-[160vmax] h-[160vmax] bg-[conic-gradient(from_0deg,transparent_0deg,rgba(251,191,36,0.45)_12deg,transparent_28deg,transparent_60deg,rgba(251,191,36,0.35)_74deg,transparent_90deg,transparent_140deg,rgba(251,191,36,0.4)_155deg,transparent_170deg,transparent_220deg,rgba(251,191,36,0.35)_235deg,transparent_250deg,transparent_300deg,rgba(251,191,36,0.4)_315deg,transparent_330deg)] animate-sunbeam-spin" />
          </div>

          <div className="pointer-events-auto relative z-10 w-full max-w-lg rounded-2xl border-2 border-amber-300 bg-black/80 px-6 py-7 text-center shadow-[0_0_50px_rgba(251,191,36,0.4)] backdrop-blur-md">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full border-2 border-emerald-300 bg-emerald-500/20 text-emerald-300 animate-gold-float">
              <LockOpen className="h-7 w-7" strokeWidth={2.5} />
            </div>
            <p className="font-arcade text-sm font-black uppercase tracking-[0.3em] text-amber-300">
              Vault Cracked
            </p>
            <h2 className="mt-1 font-arcade text-5xl sm:text-6xl font-black italic uppercase tracking-wide text-amber-50 leading-none">
              {gameState.mode === 'COLLAB' ? 'Heist Complete!' : `${winnerPlayer.username} Wins!`}
            </h2>
            <p className="mt-2 text-sm font-bold text-amber-200 tabular-nums">
              Time: {formatBankJobClock(gameState.mode === 'COLLAB' ? gameState.timeLimitMs - gameState.sharedTimeRemainingMs : gameState.timeLimitMs - winnerPlayer.timeRemainingMs)}{' '}
              · Darts:{' '}
              {gameState.mode === 'COLLAB'
                ? gameState.totalTeamDarts
                : winnerPlayer.totalDartsThrown}
            </p>

            {gameState.mode === 'BATTLE' && (
              <div className="mt-4 space-y-1.5 text-left">
                {battleStandings.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm tabular-nums"
                  >
                    <span className="font-arcade text-lg font-black italic uppercase text-white">
                      #{idx + 1} {p.username}
                    </span>
                    <span className="text-xs font-bold text-amber-300">
                      {getUnlockedCount(p.vault)}/{BANK_JOB_CODE_COUNT} ·{' '}
                      {formatBankJobClock(p.timeRemainingMs)} left
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-6 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void startHeist()}
                className="rounded-xl border-2 border-yellow-200 bg-gradient-to-b from-amber-300 via-amber-500 to-amber-700 py-3 font-arcade text-2xl font-black italic uppercase tracking-wider text-black transition hover:brightness-110 cursor-pointer"
              >
                Rematch
              </button>
              <button
                type="button"
                onClick={() => {
                  BankJobAudio.stopMusic();
                  setScreen('SETUP');
                }}
                className="rounded-xl border-2 border-white/30 bg-zinc-900 py-3 font-arcade text-2xl font-black italic uppercase tracking-wider text-white transition hover:border-amber-400 cursor-pointer"
              >
                Setup
              </button>
              <button
                type="button"
                onClick={() => router.push('/')}
                className="col-span-2 rounded-xl border border-zinc-700 bg-black/70 py-2.5 text-xs font-black uppercase tracking-[0.22em] text-zinc-300 transition hover:border-white hover:text-white cursor-pointer"
              >
                Back to Lobby
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BUSTED OVERLAY: TIME UP */}
      {isBusted && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center p-4 sm:p-6">
          <div className="animate-busted-slam mb-5 rounded-2xl border-[6px] border-red-400 bg-red-950/90 px-10 py-3 shadow-[0_0_60px_rgba(239,68,68,0.65)]">
            <h2 className="font-arcade text-6xl sm:text-8xl font-black uppercase tracking-wider text-red-400 leading-none">
              Busted!
            </h2>
          </div>

          <p className="mb-5 font-arcade text-xl sm:text-2xl font-black uppercase tracking-[0.24em] text-white drop-shadow-[0_2px_8px_rgba(0,0,0,1)]">
            Time is up · The cops are here
          </p>

          <div className="w-full max-w-md rounded-2xl border-2 border-red-500/50 bg-black/82 p-5 text-center backdrop-blur-md">
            {gameState.mode === 'BATTLE' ? (
              <div className="mb-4 space-y-1.5 text-left">
                <p className="mb-2 text-center font-arcade text-sm font-black uppercase tracking-[0.22em] text-amber-300">
                  Winner: {winnerPlayer.username} (most cracked)
                </p>
                {battleStandings.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm tabular-nums"
                  >
                    <span className="font-arcade text-lg font-black italic uppercase text-white">
                      #{idx + 1} {p.username}
                    </span>
                    <span className="text-xs font-bold text-zinc-300">
                      {getUnlockedCount(p.vault)}/{BANK_JOB_CODE_COUNT} codes
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mb-4 text-sm font-bold text-zinc-300 tabular-nums">
                Cracked {getUnlockedCount(activeVault)} of {BANK_JOB_CODE_COUNT} codes in{' '}
                {gameState.totalTeamDarts} darts
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void startHeist()}
                className="rounded-xl border-2 border-yellow-200 bg-gradient-to-b from-amber-300 via-amber-500 to-amber-700 py-3 font-arcade text-2xl font-black italic uppercase tracking-wider text-black transition hover:brightness-110 cursor-pointer"
              >
                Try Again
              </button>
              <button
                type="button"
                onClick={() => setScreen('SETUP')}
                className="rounded-xl border-2 border-white/30 bg-zinc-900 py-3 font-arcade text-2xl font-black italic uppercase tracking-wider text-white transition hover:border-amber-400 cursor-pointer"
              >
                Setup
              </button>
              <button
                type="button"
                onClick={() => router.push('/')}
                className="col-span-2 rounded-xl border border-zinc-700 bg-black/70 py-2.5 text-xs font-black uppercase tracking-[0.22em] text-zinc-300 transition hover:border-white hover:text-white cursor-pointer"
              >
                Back to Lobby
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Always-Accessible Bottom-Center Arcade Numpad with Handle */}
      {gameState.phase === 'PLAY' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-12 z-40 flex justify-center lg:bottom-0">
          <div className="pointer-events-auto w-full max-w-lg flex justify-center">
            <ArcadeNumpad
              activeGooierName={activePlayer.username}
              dartsThrownCount={gameState.dartsThrownThisVisit.length}
              lastDarts={gameState.dartsThrownThisVisit.map((d) => d.dart)}
              canUndo={history.length > 0}
              awaitingTakeout={awaitingTakeout}
              onUndo={handleUndo}
              onThrow={(score, mult, label) => void handleThrow(score, mult, label)}
              onEndTurn={handleNext}
              color="#fbbf24"
            />
          </div>
        </div>
      )}

      {/* Bottom Control Bar */}
      <footer className="fixed inset-x-0 bottom-0 z-30 flex flex-wrap items-center justify-between gap-2 border-t border-amber-500/30 bg-black/88 px-3 py-2 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              BankJobAudio.unlock();
              setMusicOn((prev) => !prev);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider transition whitespace-nowrap cursor-pointer ${
              musicOn
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:border-zinc-400 hover:text-white'
            }`}
          >
            <Music className="h-3.5 w-3.5" />
            Music: {musicOn ? 'On' : 'Off'}
          </button>

          <button
            type="button"
            onClick={() => {
              BankJobAudio.unlock();
              setEffectsOn((prev) => !prev);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider transition whitespace-nowrap cursor-pointer ${
              effectsOn
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:border-zinc-400 hover:text-white'
            }`}
          >
            {effectsOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            Effects: {effectsOn ? 'On' : 'Off'}
          </button>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-300 transition hover:border-white hover:text-white whitespace-nowrap"
          >
            <Home className="h-3.5 w-3.5" />
            Lobby
          </Link>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={handleUndo}
            disabled={history.length === 0 || gameState.phase !== 'PLAY'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-200 transition hover:border-amber-400 disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Correct Dart
          </button>

          <button
            type="button"
            onClick={handleNext}
            disabled={gameState.phase !== 'PLAY'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/75 bg-amber-500/20 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-200 transition hover:bg-amber-400 hover:text-black disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
          >
            <SkipForward className="h-3.5 w-3.5" />
            Next
          </button>

          <button
            type="button"
            onClick={() => void startHeist()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-300 transition hover:border-white hover:text-white whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </footer>

      {recordData && (
        <NewRecordModal
          show={true}
          type={recordData.type}
          value={recordData.value}
          playerName={recordData.name}
          extraRecords={recordData.extraRecords}
          onClose={() => setRecordData(null)}
        />
      )}
    </main>
  );
}
