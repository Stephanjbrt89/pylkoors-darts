// lib/engines/bankJob.ts
import type { Dart } from '@/types/schema';

export type BankJobMode = 'COLLAB' | 'BATTLE';
export type BankJobDifficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type BankJobPhase = 'PLAY' | 'VICTORY' | 'BUSTED';

export const BANK_JOB_TIME_LIMIT_MS = 5 * 60 * 1000; // 5:00
export const BANK_JOB_CODE_COUNT = 5;

export interface BankJobDifficultyConfig {
  id: BankJobDifficulty;
  label: string;
  min: number;
  max: number;
  locks: number;
  rangeLabel: string;
}

export const BANK_JOB_DIFFICULTIES: Record<BankJobDifficulty, BankJobDifficultyConfig> = {
  EASY: {
    id: 'EASY',
    label: 'Easy',
    min: 21,
    max: 60,
    locks: 1,
    rangeLabel: 'Codes 21 – 60',
  },
  MEDIUM: {
    id: 'MEDIUM',
    label: 'Medium',
    min: 40,
    max: 85,
    locks: 2,
    rangeLabel: 'Codes 40 – 85',
  },
  HARD: {
    id: 'HARD',
    label: 'Hard',
    min: 40,
    max: 121,
    locks: 3,
    rangeLabel: 'Codes 40 – 121',
  },
};

export interface BankJobCodeLock {
  index: number;
  value: number;
  unlocked: boolean;
  unlockedById?: string;
  unlockedByName?: string;
  unlockedAtMs?: number;
}

export interface BankJobVault {
  codes: BankJobCodeLock[];
  currentCodeIndex: number;
  codePointsScored: number;
}

export interface BankJobVisitDart {
  dart: Dart;
  points: number;
  codeIndex: number;
  outcome: 'HIT' | 'CRACKED' | 'BUST';
}

export interface BankJobPlayerInput {
  id: string;
  username: string;
  avatar_url: string;
}

export interface BankJobPlayer extends BankJobPlayerInput {
  timeRemainingMs: number;
  isTimedOut: boolean;
  totalDartsThrown: number;
  bustCount: number;
  codesCrackedCount: number;
  finishedAtMs?: number;
  vault: BankJobVault;
}

export type BankJobEvent =
  | { type: 'CODE_CRACKED'; codeIndex: number; codeValue: number; playerId: string; id: number }
  | { type: 'BUST'; codeIndex: number; codeValue: number; playerId: string; id: number }
  | { type: 'TIME_OUT_PLAYER'; playerId: string; id: number }
  | { type: 'VICTORY'; playerId: string; id: number }
  | { type: 'BUSTED'; id: number };

export interface BankJobState {
  mode: BankJobMode;
  difficulty: BankJobDifficulty;
  timeLimitMs: number;
  sharedTimeRemainingMs: number;
  sharedVault: BankJobVault;
  players: BankJobPlayer[];
  currentTurnIndex: number;
  dartsThrownThisVisit: BankJobVisitDart[];
  visitComplete: boolean;
  phase: BankJobPhase;
  winnerId: string | null;
  elapsedMatchMs: number;
  finishedElapsedMs: number | null;
  totalTeamDarts: number;
  lastEvent: BankJobEvent | null;
  eventSeq: number;
}

function generateUniqueCodes(difficulty: BankJobDifficulty, count = BANK_JOB_CODE_COUNT): BankJobCodeLock[] {
  const { min, max } = BANK_JOB_DIFFICULTIES[difficulty];
  const picked = new Set<number>();

  while (picked.size < count) {
    const value = Math.floor(Math.random() * (max - min + 1)) + min;
    picked.add(value);
  }

  return Array.from(picked).map((value, index) => ({
    index,
    value,
    unlocked: false,
  }));
}

function createVault(difficulty: BankJobDifficulty): BankJobVault {
  return {
    codes: generateUniqueCodes(difficulty),
    currentCodeIndex: 0,
    codePointsScored: 0,
  };
}

function cloneVault(vault: BankJobVault): BankJobVault {
  return {
    ...vault,
    codes: vault.codes.map((c) => ({ ...c })),
  };
}

export function getActiveVault(state: BankJobState, playerIndex = state.currentTurnIndex): BankJobVault {
  if (state.mode === 'COLLAB') return state.sharedVault;
  return state.players[playerIndex]?.vault ?? state.sharedVault;
}

export function getActiveTimeRemainingMs(state: BankJobState, playerIndex = state.currentTurnIndex): number {
  if (state.mode === 'COLLAB') return state.sharedTimeRemainingMs;
  return state.players[playerIndex]?.timeRemainingMs ?? 0;
}

export function getUnlockedCount(vault: BankJobVault): number {
  return vault.codes.filter((c) => c.unlocked).length;
}

export function formatBankJobClock(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSeconds = Math.ceil(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function getBattleStandings(state: BankJobState): BankJobPlayer[] {
  return [...state.players].sort((a, b) => {
    const aUnlocked = getUnlockedCount(a.vault);
    const bUnlocked = getUnlockedCount(b.vault);
    if (bUnlocked !== aUnlocked) return bUnlocked - aUnlocked;

    // Both finished all 5 codes: fastest (most time left) wins
    if (aUnlocked === BANK_JOB_CODE_COUNT && bUnlocked === BANK_JOB_CODE_COUNT) {
      return b.timeRemainingMs - a.timeRemainingMs;
    }

    // Fewer points remaining on current code wins tie-break
    const aCurrentTarget = a.vault.codes[a.vault.currentCodeIndex]?.value ?? 0;
    const bCurrentTarget = b.vault.codes[b.vault.currentCodeIndex]?.value ?? 0;
    const aNeed = Math.max(0, aCurrentTarget - a.vault.codePointsScored);
    const bNeed = Math.max(0, bCurrentTarget - b.vault.codePointsScored);
    if (aNeed !== bNeed) return aNeed - bNeed;

    return b.timeRemainingMs - a.timeRemainingMs;
  });
}

function findNextPlayablePlayerIndex(players: BankJobPlayer[], startIndex: number): number {
  for (let offset = 1; offset <= players.length; offset++) {
    const candidate = (startIndex + offset) % players.length;
    if (!players[candidate].isTimedOut) {
      return candidate;
    }
  }
  return -1;
}

export const BankJobEngine = {
  createInitialState: (
    players: BankJobPlayerInput[],
    mode: BankJobMode,
    difficulty: BankJobDifficulty
  ): BankJobState => {
    const effectiveMode: BankJobMode = players.length < 2 ? 'COLLAB' : mode;
    const sharedVault = createVault(difficulty);

    return {
      mode: effectiveMode,
      difficulty,
      timeLimitMs: BANK_JOB_TIME_LIMIT_MS,
      sharedTimeRemainingMs: BANK_JOB_TIME_LIMIT_MS,
      sharedVault,
      players: players.map((p) => ({
        id: String(p.id),
        username: String(p.username),
        avatar_url: String(p.avatar_url || '/avatars/1.jpg'),
        timeRemainingMs: BANK_JOB_TIME_LIMIT_MS,
        isTimedOut: false,
        totalDartsThrown: 0,
        bustCount: 0,
        codesCrackedCount: 0,
        vault: effectiveMode === 'BATTLE' ? createVault(difficulty) : cloneVault(sharedVault),
      })),
      currentTurnIndex: 0,
      dartsThrownThisVisit: [],
      visitComplete: false,
      phase: 'PLAY',
      winnerId: null,
      elapsedMatchMs: 0,
      finishedElapsedMs: null,
      totalTeamDarts: 0,
      lastEvent: null,
      eventSeq: 0,
    };
  },

  /**
   * Process one dart throw (Autodarts or manual).
   * Cracking on Dart 1 or 2 immediately advances to the next code so remaining
   * darts carry straight into the next lock.
   * Overshooting immediately ends the turn with zero time penalty.
   */
  handleThrow: (state: BankJobState, dart: Dart): BankJobState => {
    if (
      state.phase !== 'PLAY' ||
      state.visitComplete ||
      state.dartsThrownThisVisit.length >= 3
    ) {
      return state;
    }

    const activePlayer = state.players[state.currentTurnIndex];
    if (!activePlayer || activePlayer.isTimedOut) return state;

    const points = Math.max(0, dart.score * dart.multiplier);
    const nextPlayers = state.players.map((p) => ({ ...p, vault: cloneVault(p.vault) }));
    const nextPlayer = nextPlayers[state.currentTurnIndex];
    const nextSharedVault = cloneVault(state.sharedVault);
    const activeVault = state.mode === 'COLLAB' ? nextSharedVault : nextPlayer.vault;
    const currentCode = activeVault.codes[activeVault.currentCodeIndex];

    if (!currentCode) return state;

    nextPlayer.totalDartsThrown += 1;
    const nextTotalTeamDarts = state.totalTeamDarts + 1;
    const newCodeTotal = activeVault.codePointsScored + points;
    const nextSeq = state.eventSeq + 1;

    let outcome: BankJobVisitDart['outcome'] = 'HIT';
    let nextVisitComplete = false;
    let nextPhase: BankJobPhase = state.phase;
    let nextWinnerId = state.winnerId;
    let nextFinishedElapsedMs = state.finishedElapsedMs;
    let nextEvent: BankJobEvent | null = state.lastEvent;

    if (newCodeTotal === currentCode.value) {
      // EXACT CODE MATCH -> POP THE LOCK!
      outcome = 'CRACKED';
      const playerElapsed =
        state.mode === 'COLLAB'
          ? state.timeLimitMs - state.sharedTimeRemainingMs
          : state.timeLimitMs - nextPlayer.timeRemainingMs;

      currentCode.unlocked = true;
      currentCode.unlockedById = nextPlayer.id;
      currentCode.unlockedByName = nextPlayer.username;
      currentCode.unlockedAtMs = playerElapsed;

      nextPlayer.codesCrackedCount += 1;
      activeVault.codePointsScored = 0;

      const nextCodeIdx = activeVault.currentCodeIndex + 1;
      if (nextCodeIdx >= activeVault.codes.length) {
        // ALL 5 CODES CRACKED -> VICTORY!
        nextPhase = 'VICTORY';
        nextWinnerId = nextPlayer.id;
        nextFinishedElapsedMs = state.elapsedMatchMs;
        nextPlayer.finishedAtMs = playerElapsed;
        nextVisitComplete = true;
        nextEvent = {
          type: 'VICTORY',
          playerId: nextPlayer.id,
          id: nextSeq,
        };
      } else {
        // Move immediately to the next lock; remaining darts carry over!
        activeVault.currentCodeIndex = nextCodeIdx;
        nextEvent = {
          type: 'CODE_CRACKED',
          codeIndex: currentCode.index,
          codeValue: currentCode.value,
          playerId: nextPlayer.id,
          id: nextSeq,
        };
        if (state.dartsThrownThisVisit.length + 1 >= 3) {
          nextVisitComplete = true;
        }
      }
    } else if (newCodeTotal > currentCode.value) {
      // OVERSHOOT -> BUST! Ends turn immediately, NO extra time penalty.
      outcome = 'BUST';
      activeVault.codePointsScored = 0;
      nextPlayer.bustCount += 1;
      nextVisitComplete = true;
      nextEvent = {
        type: 'BUST',
        codeIndex: currentCode.index,
        codeValue: currentCode.value,
        playerId: nextPlayer.id,
        id: nextSeq,
      };
    } else {
      // Still under the code target
      activeVault.codePointsScored = newCodeTotal;
      if (state.dartsThrownThisVisit.length + 1 >= 3) {
        // Visit ended without cracking — reset code progress for next turn
        nextVisitComplete = true;
      }
    }

    const nextDarts: BankJobVisitDart[] = [
      ...state.dartsThrownThisVisit,
      {
        dart,
        points,
        codeIndex: currentCode.index,
        outcome,
      },
    ];

    return {
      ...state,
      sharedVault: nextSharedVault,
      players: nextPlayers,
      dartsThrownThisVisit: nextDarts,
      visitComplete: nextVisitComplete,
      phase: nextPhase,
      winnerId: nextWinnerId,
      finishedElapsedMs: nextFinishedElapsedMs,
      totalTeamDarts: nextTotalTeamDarts,
      lastEvent: nextEvent,
      eventSeq: nextSeq,
    };
  },

  /**
   * End the current visit (after takeout or manual Next button).
   * Resets any unfinished progress on the current lock and moves to the next player.
   */
  endTurn: (state: BankJobState): BankJobState => {
    if (state.phase !== 'PLAY') return state;

    const nextPlayers = state.players.map((p) => ({ ...p, vault: cloneVault(p.vault) }));
    const nextSharedVault = cloneVault(state.sharedVault);

    if (state.mode === 'COLLAB') {
      nextSharedVault.codePointsScored = 0;
    } else {
      const current = nextPlayers[state.currentTurnIndex];
      if (current) {
        current.vault.codePointsScored = 0;
      }
    }

    const nextIdx = findNextPlayablePlayerIndex(nextPlayers, state.currentTurnIndex);
    if (nextIdx === -1) {
      const standings = getBattleStandings({
        ...state,
        players: nextPlayers,
        sharedVault: nextSharedVault,
      });
      return {
        ...state,
        sharedVault: nextSharedVault,
        players: nextPlayers,
        dartsThrownThisVisit: [],
        visitComplete: false,
        phase: 'BUSTED',
        winnerId: standings[0]?.id ?? null,
        finishedElapsedMs: state.elapsedMatchMs,
        eventSeq: state.eventSeq + 1,
        lastEvent: { type: 'BUSTED', id: state.eventSeq + 1 },
      };
    }

    return {
      ...state,
      sharedVault: nextSharedVault,
      players: nextPlayers,
      currentTurnIndex: nextIdx,
      dartsThrownThisVisit: [],
      visitComplete: false,
    };
  },

  /**
   * Advance countdown clock by deltaMs.
   * - Collab: shared clock ticks continuously while phase === 'PLAY'.
   * - Battle: chess-style clock — only the active player's clock ticks,
   *   automatically pausing during takeout holds (visitComplete === true).
   */
  tick: (state: BankJobState, deltaMs: number): BankJobState => {
    if (state.phase !== 'PLAY' || deltaMs <= 0) return state;

    if (state.mode === 'COLLAB') {
      const nextSharedMs = Math.max(0, state.sharedTimeRemainingMs - deltaMs);
      if (nextSharedMs === 0) {
        const nextSeq = state.eventSeq + 1;
        return {
          ...state,
          sharedTimeRemainingMs: 0,
          elapsedMatchMs: state.elapsedMatchMs + deltaMs,
          phase: 'BUSTED',
          winnerId: null,
          finishedElapsedMs: state.elapsedMatchMs + deltaMs,
          eventSeq: nextSeq,
          lastEvent: { type: 'BUSTED', id: nextSeq },
        };
      }
      return {
        ...state,
        sharedTimeRemainingMs: nextSharedMs,
        elapsedMatchMs: state.elapsedMatchMs + deltaMs,
      };
    }

    // BATTLE mode: chess-style per-player clock (paused while waiting for takeout)
    if (state.visitComplete) return state;

    const currentPlayer = state.players[state.currentTurnIndex];
    if (!currentPlayer || currentPlayer.isTimedOut) return state;

    const nextTime = Math.max(0, currentPlayer.timeRemainingMs - deltaMs);
    const nextPlayers = state.players.map((p, idx) =>
      idx === state.currentTurnIndex
        ? {
            ...p,
            timeRemainingMs: nextTime,
            isTimedOut: nextTime === 0,
            vault: cloneVault(p.vault),
          }
        : { ...p, vault: cloneVault(p.vault) }
    );

    if (nextTime > 0) {
      return {
        ...state,
        players: nextPlayers,
        elapsedMatchMs: state.elapsedMatchMs + deltaMs,
      };
    }

    // Player ran out of time -> reset unfinished lock progress
    nextPlayers[state.currentTurnIndex].vault.codePointsScored = 0;

    const nextSeq = state.eventSeq + 1;
    const nextPlayable = findNextPlayablePlayerIndex(nextPlayers, state.currentTurnIndex);

    if (nextPlayable === -1) {
      const standings = getBattleStandings({ ...state, players: nextPlayers });
      return {
        ...state,
        players: nextPlayers,
        elapsedMatchMs: state.elapsedMatchMs + deltaMs,
        dartsThrownThisVisit: [],
        visitComplete: false,
        phase: 'BUSTED',
        winnerId: standings[0]?.id ?? null,
        finishedElapsedMs: state.elapsedMatchMs + deltaMs,
        eventSeq: nextSeq,
        lastEvent: { type: 'BUSTED', id: nextSeq },
      };
    }

    // If the timed-out player had darts in the board, hold for takeout before next player
    const holdForTakeout = state.dartsThrownThisVisit.length > 0;
    return {
      ...state,
      players: nextPlayers,
      elapsedMatchMs: state.elapsedMatchMs + deltaMs,
      currentTurnIndex: holdForTakeout ? state.currentTurnIndex : nextPlayable,
      dartsThrownThisVisit: holdForTakeout ? state.dartsThrownThisVisit : [],
      visitComplete: holdForTakeout,
      eventSeq: nextSeq,
      lastEvent: {
        type: 'TIME_OUT_PLAYER',
        playerId: currentPlayer.id,
        id: nextSeq,
      },
    };
  },

  /**
   * Restore a prior snapshot while keeping the real live clocks moving forward
   * so undoing a dart never rewinds the countdown timer.
   */
  restoreWithLiveClocks: (snapshot: BankJobState, liveState: BankJobState): BankJobState => {
    const restoredPlayers = snapshot.players.map((p) => {
      const liveMatch = liveState.players.find((lp) => lp.id === p.id);
      if (!liveMatch) return { ...p, vault: cloneVault(p.vault) };
      return {
        ...p,
        timeRemainingMs: liveMatch.timeRemainingMs,
        isTimedOut: liveMatch.isTimedOut,
        vault: cloneVault(p.vault),
      };
    });

    return {
      ...snapshot,
      sharedVault: cloneVault(snapshot.sharedVault),
      sharedTimeRemainingMs: liveState.sharedTimeRemainingMs,
      elapsedMatchMs: liveState.elapsedMatchMs,
      players: restoredPlayers,
      phase: 'PLAY',
      winnerId: null,
      finishedElapsedMs: null,
    };
  },
};
