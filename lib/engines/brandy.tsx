// lib/engines/brandy.tsx
import { Dart } from '@/types/schema';

export type BrandyEventType = 'HAPPY_HOUR' | 'ANGRY_BARTENDER';

export const HAPPY_HOUR_BONUS_ML = 20;
export const BRANDY_EVENT_DURATION_ROUNDS = 2;

export interface BrandyScheduledEvent {
  type: BrandyEventType;
  startRound: number;
  endRound: number;
  bonusMl?: number;
  blockedNumbers?: number[];
}

export interface BrandyPlayer {
  id: string;
  username: string;
  avatar_url: string;
  completedGlasses: number;
  currentGlassMl: number;
  totalDarts: number;
}

export interface BrandyState {
  players: BrandyPlayer[];
  currentTurnIndex: number;
  dartsThrown: Dart[];
  targetMl: number;
  totalGlasses: number;
  isFinished: boolean;
  winnerId: string | null;
  phase: 'PLAY' | 'FINISHED';
  lastActionSummary: string | null;
  lastActionType: 'OVERPOUR' | 'CAP' | 'POUR' | 'PENALTY' | 'NONE';
  lastDartDeltaMl?: number;
  lastDartBonusMl?: number;
  turnLocked?: boolean;
  roundNumber: number;
  turnsInRound: number;
  eventSchedule: BrandyScheduledEvent[];
}

function pickDistinctBoardNumbers(count: number): number[] {
  const pool = Array.from({ length: 20 }, (_, i) => i + 1);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count).sort((a, b) => a - b);
}

function generateEventSchedule(): BrandyScheduledEvent[] {
  // 4 non-overlapping 2-round windows spread across rounds 2–13 with at least 1 normal round between them
  const startSlots = [
    2 + Math.floor(Math.random() * 2),  // 2 or 3
    5 + Math.floor(Math.random() * 2),  // 5 or 6
    8 + Math.floor(Math.random() * 2),  // 8 or 9
    11 + Math.floor(Math.random() * 2), // 11 or 12
  ];

  // Exactly 2 Happy Hours + 2 Angry Bartenders in random order
  const types: BrandyEventType[] = [
    'HAPPY_HOUR',
    'HAPPY_HOUR',
    'ANGRY_BARTENDER',
    'ANGRY_BARTENDER',
  ];
  for (let i = types.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [types[i], types[j]] = [types[j], types[i]];
  }

  return startSlots.map((startRound, idx) => {
    const type = types[idx];
    if (type === 'HAPPY_HOUR') {
      return {
        type,
        startRound,
        endRound: startRound + BRANDY_EVENT_DURATION_ROUNDS - 1,
        bonusMl: HAPPY_HOUR_BONUS_ML,
      };
    }
    return {
      type,
      startRound,
      endRound: startRound + BRANDY_EVENT_DURATION_ROUNDS - 1,
      blockedNumbers: pickDistinctBoardNumbers(3),
    };
  });
}

export function getActiveBrandyEvent(state: BrandyState): BrandyScheduledEvent | null {
  const schedule = state.eventSchedule || [];
  const round = state.roundNumber || 1;
  return schedule.find((ev) => round >= ev.startRound && round <= ev.endRound) || null;
}

export function getBrandyEventProgress(
  state: BrandyState
): { roundsRemaining: number; dartsRemaining: number } | null {
  const active = getActiveBrandyEvent(state);
  if (!active) return null;
  const round = state.roundNumber || 1;
  const turnsInRound = state.turnsInRound || 0;
  const playerCount = Math.max(1, state.players.length);

  const roundsRemaining = Math.max(1, active.endRound - round + 1);
  const fullFutureRounds = Math.max(0, active.endRound - round);
  const turnsLeftThisRound = Math.max(1, playerCount - turnsInRound);
  const dartsLeftThisTurn = Math.max(0, 3 - state.dartsThrown.length);
  const dartsRemaining = Math.max(
    0,
    dartsLeftThisTurn + Math.max(0, turnsLeftThisRound - 1) * 3 + fullFutureRounds * playerCount * 3
  );

  return { roundsRemaining, dartsRemaining };
}

export const BrandyEngine = {
  createInitialState: (players: { id: string; username: string; avatar_url: string }[]): BrandyState => {
    // RANDOMIZE STARTING PLAYER IMMEDIATELY
    const randomIndex = Math.floor(Math.random() * players.length);

    return {
      players: players.map((p) => ({
        id: p.id,
        username: p.username,
        avatar_url: p.avatar_url,
        completedGlasses: 0,
        currentGlassMl: 0,
        totalDarts: 0,
      })),
      currentTurnIndex: randomIndex,
      dartsThrown: [],
      targetMl: 500,
      totalGlasses: 4,
      isFinished: false,
      winnerId: null,
      phase: 'PLAY',
      lastActionSummary: null,
      lastActionType: 'NONE',
      lastDartDeltaMl: 0,
      lastDartBonusMl: 0,
      roundNumber: 1,
      turnsInRound: 0,
      eventSchedule: generateEventSchedule(),
    };
  },

  handleThrow: (state: BrandyState, dart: Dart): BrandyState => {
    if (state.phase !== 'PLAY' || state.isFinished || state.turnLocked || state.dartsThrown.length >= 3) {
      return state;
    }

    const newState: BrandyState = {
      ...state,
      players: state.players.map((p) => ({ ...p })),
      roundNumber: state.roundNumber || 1,
      turnsInRound: state.turnsInRound || 0,
      eventSchedule: state.eventSchedule || [],
    };
    const currentPlayer = newState.players[newState.currentTurnIndex];
    const activeEvent = getActiveBrandyEvent(newState);

    const isScoringHit = dart.score > 0 && dart.multiplier > 0;
    const baseMl = isScoringHit ? dart.score * dart.multiplier * 10 : 0;

    currentPlayer.totalDarts += 1;
    newState.lastActionSummary = null;
    newState.lastDartBonusMl = 0;

    // 1. Check ANGRY BARTENDER penalty (hits any of the 3 blocked numbers)
    const isAngryPenalty =
      activeEvent?.type === 'ANGRY_BARTENDER' &&
      isScoringHit &&
      Boolean(activeEvent.blockedNumbers?.includes(dart.score));

    if (isAngryPenalty) {
      currentPlayer.currentGlassMl = Math.max(0, currentPlayer.currentGlassMl - baseMl);
      newState.lastActionType = 'PENALTY';
      newState.lastDartDeltaMl = -baseMl;
      newState.lastActionSummary = `ANGRY BARTENDER! -${baseMl}ml from your glass`;
    } else {
      // 2. Normal pour + optional Happy Hour +20ml bonus on scoring hits
      const bonusMl =
        activeEvent?.type === 'HAPPY_HOUR' && isScoringHit
          ? activeEvent.bonusMl ?? HAPPY_HOUR_BONUS_ML
          : 0;
      const mlAdded = baseMl + bonusMl;
      const newVolume = currentPlayer.currentGlassMl + mlAdded;
      newState.lastDartDeltaMl = mlAdded;
      newState.lastDartBonusMl = bonusMl;

      const isExactCap = newVolume === state.targetMl;
      const isFuzzyCap =
        mlAdded > 0 &&
        (state.targetMl - currentPlayer.currentGlassMl) % 10 !== 0 &&
        Math.abs(newVolume - state.targetMl) < 10;

      if (isExactCap || isFuzzyCap) {
        currentPlayer.completedGlasses += 1;
        currentPlayer.currentGlassMl = 0;
        newState.lastActionSummary = isExactCap
          ? `CAPPED! Glass #${currentPlayer.completedGlasses} complete!`
          : `CAPPED! (${newVolume}ml accepted for ${state.targetMl}ml) Glass #${currentPlayer.completedGlasses} complete!`;
        newState.lastActionType = 'CAP';

        if (currentPlayer.completedGlasses === state.totalGlasses) {
          newState.isFinished = true;
          newState.winnerId = currentPlayer.id;
          newState.phase = 'FINISHED';
        }
      } else if (newVolume > state.targetMl) {
        currentPlayer.currentGlassMl = Math.floor(currentPlayer.currentGlassMl / 2);
        newState.lastActionSummary = `OVERPOUR! Glass halved to ${currentPlayer.currentGlassMl}ml`;
        newState.lastActionType = 'OVERPOUR';
      } else {
        currentPlayer.currentGlassMl = newVolume;
        newState.lastActionType = 'POUR';
      }
    }

    const currentDarts = [...newState.dartsThrown, dart];
    newState.dartsThrown = currentDarts;
    if (!newState.isFinished && (currentDarts.length >= 3 || newState.lastActionType === 'OVERPOUR')) {
      newState.turnLocked = true;
    }

    return newState;
  },

  endTurn: (state: BrandyState): BrandyState => {
    if (state.phase !== 'PLAY' || state.isFinished) return state;
    const playerCount = Math.max(1, state.players.length);
    const nextTurnsInRound = (state.turnsInRound || 0) + 1;
    const completedRound = nextTurnsInRound >= playerCount;
    return {
      ...state,
      dartsThrown: [],
      turnLocked: false,
      lastDartDeltaMl: 0,
      lastDartBonusMl: 0,
      lastActionSummary: null,
      lastActionType: 'NONE',
      currentTurnIndex: (state.currentTurnIndex + 1) % playerCount,
      roundNumber: (state.roundNumber || 1) + (completedRound ? 1 : 0),
      turnsInRound: completedRound ? 0 : nextTurnsInRound,
    };
  },
};