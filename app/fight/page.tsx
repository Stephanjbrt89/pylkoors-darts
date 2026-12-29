'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { FightEngine, FightState } from '@/lib/engines/fight';
import { getFightStageById, pickRandomFightStage } from '@/lib/config/fightStages';
import { ArcadeService } from '@/lib/services/arcadeService';
import { MatchService } from '@/lib/services/matchService';
import { SoundService } from '@/lib/services/soundService';
import { GifService } from '@/lib/services/gifService';
import { SquadSelect } from '@/components/SquadSelect';
import { ReactionOverlay } from '@/components/ReactionOverlay';
import { GooierFighter } from '@/components/GooierFighter';
import { FightCallout, FightCalloutOverlay } from '@/components/FightCalloutOverlay';
import { GameInfo } from '@/components/GameInfo';
import { ArcadeNumpad } from '@/components/ArcadeNumpad';
import { VisitDartsBar } from '@/components/VisitDartsBar';
import { AutodartsStatusBadge } from '@/components/AutodartsStatusBadge';
import { useAutodarts } from '@/lib/hooks/useAutodarts';
import { useTurnHold } from '@/lib/hooks/useTurnHold';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

type SquadMember = { id: string; username: string; avatar_url: string };

const AMBIENT_MOTES = [
  { left: '8%', bottom: '18%', size: 4, duration: 9, delay: 0 },
  { left: '16%', bottom: '12%', size: 3, duration: 11, delay: 1.8 },
  { left: '26%', bottom: '22%', size: 5, duration: 10, delay: 3.1 },
  { left: '38%', bottom: '14%', size: 3, duration: 8, delay: 0.9 },
  { left: '49%', bottom: '26%', size: 4, duration: 12, delay: 2.5 },
  { left: '61%', bottom: '16%', size: 3, duration: 9.5, delay: 4.2 },
  { left: '72%', bottom: '24%', size: 5, duration: 11, delay: 1.2 },
  { left: '83%', bottom: '10%', size: 3, duration: 8.5, delay: 3.7 },
  { left: '92%', bottom: '20%', size: 4, duration: 10.5, delay: 0.5 },
];

export default function FightGamePage() {
  const [matchId, setMatchId] = useState<string | null>(null);
  const [gameState, setGameState] = useState<FightState | null>(null);
  const [showSquadSelect, setShowSquadSelect] = useState(true);
  const [reactionUrl, setReactionUrl] = useState<string | null>(null);
  const [impactPlayerId, setImpactPlayerId] = useState<string | null>(null);
  const [impactData, setImpactData] = useState<{ val: number; multiplier: number } | null>(null);
  const [attackerId, setAttackerId] = useState<string | null>(null);
  const [healPlayerId, setHealPlayerId] = useState<string | null>(null);
  const [healValue, setHealValue] = useState<number | null>(null);
  const [shakeClass, setShakeClass] = useState<string>('');
  const [flashTone, setFlashTone] = useState<'none' | 'hit' | 'ko'>('none');
  const [callout, setCallout] = useState<FightCallout | null>(null);
  const [stageBgFailed, setStageBgFailed] = useState(false);
  const [selectedSquad, setSelectedSquad] = useState<SquadMember[]>([]);
  const [isPadExpanded, setIsPadExpanded] = useState(false);
  const [history, setHistory] = useState<FightState[]>([]);
  const router = useRouter();

  const timersRef = useRef<number[]>([]);
  const calloutSeqRef = useRef(0);

  const schedule = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
    return id;
  };

  const clearScheduled = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  useEffect(() => clearScheduled, []);

  const showCallout = (
    text: string,
    tone: FightCallout['tone'],
    subtext?: string,
    durationMs = 1150
  ) => {
    calloutSeqRef.current += 1;
    const key = calloutSeqRef.current;
    setCallout({ key, text, tone, subtext });
    schedule(() => {
      setCallout((curr) => (curr?.key === key ? null : curr));
    }, durationMs);
  };

  const clearTransientFx = () => {
    clearScheduled();
    setImpactPlayerId(null);
    setImpactData(null);
    setAttackerId(null);
    setHealPlayerId(null);
    setHealValue(null);
    setShakeClass('');
    setFlashTone('none');
    setCallout(null);
  };

  const handleStartGame = async (selectedPlayers: SquadMember[]) => {
    cancelTurnHold();
    clearTransientFx();
    setShowSquadSelect(false);
    setSelectedSquad(selectedPlayers);
    setHistory([]);
    setReactionUrl(null);
    setStageBgFailed(false);

    const nextStage = pickRandomFightStage(gameState?.stageId);

    try {
      const cleaned = selectedPlayers.map((p) => ({
        id: String(p.id),
        username: String(p.username),
        avatar_url: String(p.avatar_url),
      }));
      const id = await ArcadeService.createMultiplayerMatch(
        'ARCADE_FIGHT',
        cleaned.map((p) => p.id)
      );
      setMatchId(id);
      const initial = FightEngine.createInitialState(cleaned, nextStage.id);
      const availableNumbers = Array.from({ length: 20 }, (_, i) => i + 1).sort(
        () => Math.random() - 0.5
      );
      const finalPlayers = initial.players.map((p) => ({
        ...p,
        sectors: [availableNumbers.pop()!, availableNumbers.pop()!],
      }));
      const playState: FightState = {
        ...initial,
        players: finalPlayers,
        phase: 'PLAY',
        stageId: nextStage.id,
        comboCount: 0,
      };
      setGameState(playState);
      await ArcadeService.saveGameState(id, playState);

      showCallout('ROUND 1', 'round', nextStage.name.toUpperCase(), 800);
      schedule(() => {
        SoundService.play('fight-start');
        showCallout('FIGHT!', 'fight', undefined, 1050);
      }, 780);
    } catch (err) {
      console.error(err);
    }
  };

  const advanceTurn = () => {
    if (!gameState || !matchId || gameState.phase !== 'PLAY' || gameState.isFinished) return;
    setHistory((prev) => [...prev.slice(-29), gameState]);
    const nextState = FightEngine.endTurn(gameState);
    setGameState(nextState);
    void ArcadeService.saveGameState(matchId, nextState);
  };

  const {
    isHoldingTurn,
    isHoldingRef,
    markTurnComplete,
    cancelTurnHold,
    requestTakeoutAdvance,
    advanceImmediately,
  } = useTurnHold(advanceTurn);

  const handleUndo = () => {
    if (history.length === 0 || !matchId) return;
    cancelTurnHold();
    clearTransientFx();
    const prevSnap = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setGameState(prevSnap);
    setReactionUrl(null);
    void ArcadeService.saveGameState(matchId, prevSnap);
  };

  const handleChangePlayers = () => {
    cancelTurnHold();
    clearTransientFx();
    setReactionUrl(null);
    setHistory([]);
    setMatchId(null);
    setGameState(null);
    setShowSquadSelect(true);
  };

  const handleEndTurn = () => {
    if (!gameState || !matchId || gameState.phase !== 'PLAY' || gameState.isFinished) return;
    advanceImmediately();
  };

  const handleThrow = async (score: number, multiplier: number, label: string) => {
    if (
      !gameState ||
      !matchId ||
      gameState.isFinished ||
      isHoldingRef.current ||
      gameState.dartsThrown.length >= 3
    ) {
      return;
    }

    setHistory((prev) => [...prev.slice(-29), gameState]);
    const nextState = FightEngine.handleThrow(gameState, { score, multiplier, raw: label });
    const action = nextState.lastAction;

    if (action?.type === 'DAMAGE' && action.targetId) {
      const tid = String(action.targetId);
      const aid = action.attackerId ? String(action.attackerId) : null;
      const mult = action.multiplier ?? multiplier;
      const isKo = Boolean(action.eliminated);
      const combo = nextState.comboCount ?? 1;

      setImpactPlayerId(tid);
      setImpactData({ val: action.value, multiplier: mult });
      setAttackerId(aid);
      setFlashTone(isKo ? 'ko' : 'hit');
      setShakeClass(
        isKo
          ? 'animate-arena-shake-ko'
          : mult >= 3
            ? 'animate-arena-shake-heavy'
            : mult === 2
              ? 'animate-arena-shake-heavy'
              : 'animate-arena-shake-light'
      );

      if (isKo) {
        SoundService.play('ko');
        const victim = nextState.players.find((p) => p.id === tid);
        showCallout('K.O.!', 'ko', victim ? `${victim.username} ELIMINATED` : undefined, 1300);
        if (!nextState.isFinished) {
          schedule(() => {
            setReactionUrl(GifService.getRandomGifUrl('ELIMINATED'));
          }, 480);
        }
      } else {
        SoundService.play(
          mult >= 3 ? 'hit-critical' : mult === 2 ? 'hit-heavy' : 'hit-light'
        );
        if (combo >= 2) {
          schedule(() => SoundService.play('combo', combo - 2), 90);
          showCallout(
            `${combo} HIT COMBO`,
            mult >= 3 ? 'critical' : 'combo',
            mult >= 3 ? 'TRIPLE STRIKE' : mult === 2 ? 'DOUBLE STRIKE' : undefined,
            1000
          );
        } else if (mult >= 3) {
          showCallout('CRITICAL!', 'critical', 'TRIPLE STRIKE', 950);
        }
      }

      schedule(() => {
        setImpactPlayerId(null);
        setImpactData(null);
        setAttackerId(null);
      }, 620);
      schedule(() => setShakeClass(''), isKo ? 580 : 400);
      schedule(() => setFlashTone('none'), 260);
    } else if (action?.type === 'HEAL' && action.targetId) {
      SoundService.play('heal');
      setHealPlayerId(String(action.targetId));
      setHealValue(action.value);
      schedule(() => {
        setHealPlayerId(null);
        setHealValue(null);
      }, 700);
    }

    if (nextState.isFinished && nextState.winnerId) {
      cancelTurnHold();
      const winnerObj = nextState.players.find((p) => p.id === nextState.winnerId);
      const isPerfect = Boolean(winnerObj && winnerObj.lives >= 9);
      schedule(() => {
        SoundService.play('win');
        if (isPerfect) {
          showCallout('PERFECT!', 'perfect', `${winnerObj?.username ?? 'CHAMPION'} WINS`, 1200);
        }
        setReactionUrl(GifService.getRandomGifUrl('WINNER'));
      }, action?.eliminated ? 720 : 120);
      await MatchService.finishMatch(matchId, nextState.winnerId);
    } else if (nextState.dartsThrown.length >= 3) {
      markTurnComplete();
    }

    setGameState(nextState);
    await ArcadeService.saveGameState(matchId, nextState);
  };

  useAutodarts({
    enabled: !!matchId && gameState?.phase === 'PLAY' && !gameState?.isFinished,
    matchId: matchId || undefined,
    onThrow: (dart) => {
      if (!isHoldingRef.current && (!gameState || gameState.dartsThrown.length < 3)) {
        void handleThrow(dart.score, dart.multiplier, dart.raw);
      }
    },
    onTakeout: () => {
      if (gameState && gameState.dartsThrown.length > 0 && !gameState.isFinished) {
        requestTakeoutAdvance();
      }
    },
  });

  const stage = useMemo(
    () => getFightStageById(gameState?.stageId),
    [gameState?.stageId]
  );

  if (showSquadSelect) {
    return (
      <SquadSelect
        gameName="Fight Game"
        minPlayers={1}
        maxPlayers={6}
        onStart={handleStartGame}
        onCancel={() => router.push('/')}
      />
    );
  }
  if (!gameState) return null;

  const activeUser = gameState.players[gameState.currentTurnIndex];
  const winner = gameState.players.find((p) => p.id === gameState.winnerId);
  const isPerfectWin = Boolean(winner && winner.lives >= 9);
  const playerCount = gameState.players.length;

  return (
    <main
      className="h-screen w-full overflow-hidden relative bg-[#050507] text-white"
      style={{ background: stage.fallbackGradient }}
    >
      {/* Shake-wrapped full arena */}
      <div className={`relative h-full w-full grid grid-rows-[56px_1fr_min-content] ${shakeClass}`}>
        {/* 1. ILLUSTRATED STAGE BACKDROP */}
        {!stageBgFailed && (
          <img
            src={stage.imageUrl}
            alt={stage.name}
            referrerPolicy="no-referrer"
            onError={() => setStageBgFailed(true)}
            className="pointer-events-none absolute inset-0 w-full h-full object-cover object-bottom -z-0"
          />
        )}

        {/* Stage ambient tint + edge contrast scrims */}
        <div className={`pointer-events-none absolute inset-0 ${stage.ambientTintClass}`} />
        <div
          className={`pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b ${stage.topScrimClass}`}
        />
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t ${stage.bottomScrimClass}`}
        />

        {/* Ambient floating dust/ember motes */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {AMBIENT_MOTES.map((m, idx) => (
            <span
              key={idx}
              className="absolute rounded-full animate-mote-drift"
              style={{
                left: m.left,
                bottom: m.bottom,
                width: m.size,
                height: m.size,
                backgroundColor: stage.particleColor,
                boxShadow: `0 0 8px ${stage.particleColor}`,
                animationDuration: `${m.duration}s`,
                animationDelay: `${m.delay}s`,
              }}
            />
          ))}
        </div>

        {/* Impact screen flash */}
        {flashTone !== 'none' && (
          <div
            className={`pointer-events-none absolute inset-0 z-[120] animate-hit-flash ${
              flashTone === 'ko' ? 'bg-red-500/50' : 'bg-white/35'
            }`}
          />
        )}

        {/* 2. COMPACT TRANSLUCENT ARCADE HEADER */}
        <header className="relative z-20 w-full flex justify-between items-center gap-6 px-8 bg-black/55 backdrop-blur-sm border-b border-white/10 shrink-0">
          <Link
            href="/"
            className="bg-slate-900/90 border border-white/20 px-5 py-1.5 rounded-full text-[11px] font-black uppercase tracking-wider hover:bg-red-600 transition text-white whitespace-nowrap shrink-0"
          >
            Lobby
          </Link>

          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-arcade italic font-black uppercase text-xl tracking-[0.18em] text-white whitespace-nowrap">
              Battle Arena
            </span>
            <span aria-hidden="true" className="text-white/40 font-bold">
              &middot;
            </span>
            <span
              className="font-arcade italic font-bold uppercase text-base tracking-[0.14em] truncate"
              style={{ color: stage.accentHex }}
            >
              {stage.name}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <AutodartsStatusBadge />
            <GameInfo
              title="Fight Game"
              color="#ff003c"
              rules={[
                'Defend your 2 sectors.',
                'Hit opponents to deal damage.',
                'Hit your own sectors to heal.',
                'Doubles and triples multiply!',
              ]}
            />
          </div>
        </header>

        {/* 3. FIGHT ARENA FLOOR */}
        <div className="relative z-10 flex flex-col items-center justify-between px-4 sm:px-8 pt-2 pb-3 overflow-hidden h-full min-h-0">
          <div className="shrink-0 z-30 w-full flex justify-center">
            <VisitDartsBar
              darts={gameState.dartsThrown}
              canUndo={history.length > 0}
              onUndoLast={handleUndo}
              awaitingTakeout={isHoldingTurn || gameState.dartsThrown.length >= 3}
              onNextTurn={handleEndTurn}
              compact
            />
          </div>

          <div
            className={`relative flex items-end justify-around w-full max-w-[1720px] flex-1 min-h-0 gap-2 sm:gap-4 transition-transform duration-300 ${
              isPadExpanded ? 'scale-95 origin-top pb-1' : 'scale-100 pb-5 sm:pb-7'
            }`}
          >
            {playerCount === 2 && (
              <div className="pointer-events-none hidden sm:flex absolute top-[32%] left-1/2 -translate-x-1/2 -translate-y-1/2 z-20">
                <span
                  className="font-arcade italic font-black text-5xl xl:text-6xl text-white/85 tracking-tight"
                  style={{
                    textShadow: '0 6px 0 rgba(0,0,0,0.85), 0 0 24px rgba(0,0,0,0.55)',
                  }}
                >
                  VS
                </span>
              </div>
            )}

            {gameState.players.map((p, idx) => {
              const facing: 'right' | 'left' =
                playerCount === 1
                  ? 'right'
                  : idx < Math.ceil(playerCount / 2)
                    ? 'right'
                    : 'left';

              return (
                <div
                  key={p.id}
                  className="relative flex-1 flex justify-center items-end h-full min-w-0"
                >
                  <GooierFighter
                    player={p}
                    isActive={idx === gameState.currentTurnIndex}
                    isDamaged={impactPlayerId === p.id}
                    isHealed={healPlayerId === p.id}
                    isAttacking={attackerId === p.id && impactPlayerId !== p.id}
                    damageValue={impactPlayerId === p.id ? impactData?.val ?? null : null}
                    damageMultiplier={
                      impactPlayerId === p.id ? impactData?.multiplier ?? 1 : 1
                    }
                    healValue={healPlayerId === p.id ? healValue : null}
                    facing={facing}
                    totalPlayers={playerCount}
                    shadowColor={stage.shadowColor}
                    spotlightClass={stage.spotlightClass}
                    accentHex={stage.accentHex}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* 4. ARCADE NUMPAD */}
        {!gameState.isFinished && (
          <div className="w-full flex justify-center z-30 shrink-0">
            <ArcadeNumpad
              activeGooierName={activeUser?.username}
              dartsThrownCount={gameState.dartsThrown.length}
              lastDarts={gameState.dartsThrown}
              canUndo={history.length > 0}
              awaitingTakeout={isHoldingTurn || gameState.dartsThrown.length >= 3}
              onUndo={handleUndo}
              onThrow={handleThrow}
              onEndTurn={handleEndTurn}
              onToggle={(e) => setIsPadExpanded(e)}
              color="#ff003c"
            />
          </div>
        )}
      </div>

      {/* CENTER BATTLE CALLOUT BANNERS */}
      <FightCalloutOverlay callout={callout} />

      {/* VICTORY PLAQUE */}
      {gameState.isFinished && winner && (
        <div className="fixed inset-0 z-[1000] bg-black/88 backdrop-blur-sm flex flex-col items-center justify-center p-6 animate-in zoom-in">
          <div
            className="relative bg-[#0c1018]/95 border-4 border-amber-400 p-10 max-w-xl w-full text-center shadow-[0_24px_80px_rgba(0,0,0,0.9)]"
            style={{ clipPath: 'polygon(18px 0%, 100% 0%, calc(100% - 18px) 100%, 0% 100%)' }}
          >
            <p className="font-arcade italic font-bold uppercase tracking-[0.28em] text-sm text-amber-300 mb-1">
              {stage.name}
            </p>
            <h2
              className="font-arcade italic font-black text-7xl sm:text-8xl uppercase leading-none text-transparent bg-clip-text bg-gradient-to-b from-amber-200 via-yellow-400 to-red-500 mb-4"
              style={{ filter: 'drop-shadow(0 6px 0 rgba(0,0,0,0.85))' }}
            >
              {isPerfectWin ? 'PERFECT' : 'VICTORY'}
            </h2>
            <img
              src={winner.avatar_url}
              referrerPolicy="no-referrer"
              className="w-32 h-32 rounded-full border-4 border-amber-400 mx-auto mb-3 object-cover object-top bg-black shadow-2xl"
              alt={winner.username}
            />
            <p className="font-arcade italic font-black text-4xl text-white uppercase leading-none">
              {winner.username}
            </p>
            <p className="font-arcade italic font-bold uppercase tracking-[0.2em] text-base text-slate-300 mt-1 tabular-nums">
              Final HP {winner.lives} / 9
            </p>
            <div className="grid grid-cols-2 gap-4 mt-8">
              <button
                onClick={() =>
                  handleStartGame(selectedSquad.length > 0 ? selectedSquad : gameState.players)
                }
                className="bg-amber-400 text-slate-950 py-4 rounded-xl font-arcade italic font-black text-2xl hover:bg-amber-300 transition uppercase cursor-pointer"
              >
                Rematch
              </button>
              <button
                onClick={() => router.push('/')}
                className="bg-slate-900 text-white border border-slate-600 py-4 rounded-xl font-arcade italic font-black text-2xl hover:bg-red-600 transition uppercase cursor-pointer"
              >
                Lobby
              </button>
              <button
                onClick={handleChangePlayers}
                className="col-span-2 bg-slate-800/90 text-slate-100 border border-slate-600 py-3.5 rounded-xl font-arcade italic font-black text-lg hover:bg-slate-700 hover:text-white transition uppercase tracking-wider cursor-pointer"
              >
                Rematch with Different Players
              </button>
            </div>
          </div>
        </div>
      )}

      <ReactionOverlay url={reactionUrl} onFinished={() => setReactionUrl(null)} />
    </main>
  );
}