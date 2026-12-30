// lib/engines/halveertjies.ts
import { Dart } from '@/types/schema';

export type HalveertjiesTarget = number | 'ANY_TRIPLE' | 'ANY_DOUBLE' | 'BULL' | 'TARGET_SCORE';

export interface HalveertjiesRoundResult {
  delta: number;
  total: number;
  halved: boolean;
  hit: boolean;
}

export interface HalveertjiesPlayer {
  id: string;
  username: string;
  avatar_url: string;
  score: number;
  roundResults?: Record<number, HalveertjiesRoundResult>;
}

export interface HalveertjiesState {
  players: HalveertjiesPlayer[];
  roundIndex: number;
  currentTurnIndex: number;
  dartsThrown: Dart[];
  targets: { type: HalveertjiesTarget; label: string; value?: number }[];
  phase: 'ROULETTE' | 'PLAY' | 'FINISHED';
  isFinished: boolean;
  winnerId: string | null;
  turnResolved?: boolean;
}

export interface HalveertjiesPlayerInput {
  id: string;
  username: string;
  avatar_url: string;
}

export const HalveertjiesEngine = {
  createInitialState: (players: HalveertjiesPlayerInput[]): HalveertjiesState => {
    const randomTargetScore = Math.floor(Math.random() * (49 - 35 + 1)) + 35;

    const targets: HalveertjiesState['targets'] = [
      { type: 20, label: '20' },
      { type: 19, label: '19' },
      { type: 'TARGET_SCORE', label: `EXACT ${randomTargetScore}`, value: randomTargetScore },
      { type: 18, label: '18' },
      { type: 17, label: '17' },
      { type: 16, label: '16' },
      { type: 'ANY_TRIPLE', label: 'ANY TRIPLE' },
      { type: 15, label: '15' },
      { type: 14, label: '14' },
      { type: 13, label: '13' },
      { type: 'ANY_DOUBLE', label: 'ANY DOUBLE' },
      { type: 12, label: '12' },
      { type: 11, label: '11' },
      { type: 10, label: '10' },
      { type: 'BULL', label: 'BULLSEYE' },
    ];

    return {
      players: players.map(p => ({ 
        id: p.id, 
        username: p.username, 
        avatar_url: p.avatar_url, 
        score: 0,
        roundResults: {},
      })),
      roundIndex: 0,
      currentTurnIndex: 0,
      dartsThrown: [],
      targets,
      phase: players.length === 1 ? 'PLAY' : 'ROULETTE',
      isFinished: false,
      winnerId: null
    };
  },

  startMatch: (state: HalveertjiesState, winnerId: string): HalveertjiesState => {
    const winnerIdx = state.players.findIndex(p => p.id === winnerId);
    const reordered = [...state.players.slice(winnerIdx), ...state.players.slice(0, winnerIdx)];
    return { 
      ...state, 
      players: reordered, 
      phase: 'PLAY', 
      currentTurnIndex: 0,
      isFinished: false
    };
  },

  validateHit: (target: HalveertjiesState['targets'][0], dart: Dart): boolean => {
    if (typeof target.type === 'number') return dart.score === target.type;
    if (target.type === 'ANY_TRIPLE') return dart.multiplier === 3;
    if (target.type === 'ANY_DOUBLE') return dart.multiplier === 2;
    if (target.type === 'BULL') return dart.score === 25;
    return false; 
  },

  resolveTurn: (state: HalveertjiesState): HalveertjiesState => {
    if (state.phase !== 'PLAY' || state.isFinished || state.turnResolved) return state;

    const newState = { ...state, players: state.players.map(p => ({ ...p })) };
    const currentPlayer = newState.players[newState.currentTurnIndex];
    const currentTarget = newState.targets[newState.roundIndex];
    if (!currentPlayer || !currentTarget) return newState;

    const currentDarts = newState.dartsThrown;
    let turnTotal = 0;
    let hasHit = false;

    if (currentTarget.type === 'TARGET_SCORE') {
      const sum = currentDarts.reduce((s, d) => s + (d.score * d.multiplier), 0);
      if (sum === currentTarget.value!) {
        turnTotal = sum;
        hasHit = true;
      }
    } else {
      currentDarts.forEach(d => {
        if (HalveertjiesEngine.validateHit(currentTarget, d)) {
          turnTotal += (d.score * d.multiplier);
          hasHit = true;
        }
      });
    }

    const oldScore = currentPlayer.score;
    if (hasHit) {
      currentPlayer.score += turnTotal;
    } else {
      currentPlayer.score = Math.floor(currentPlayer.score / 2);
    }

    currentPlayer.roundResults = {
      ...(currentPlayer.roundResults ?? {}),
      [newState.roundIndex]: {
        delta: currentPlayer.score - oldScore,
        total: currentPlayer.score,
        halved: !hasHit,
        hit: hasHit,
      },
    };

    newState.turnResolved = true;
    return newState;
  },

  handleThrow: (state: HalveertjiesState, dart: Dart): HalveertjiesState => {
    if (state.phase !== 'PLAY' || state.isFinished || state.turnResolved || state.dartsThrown.length >= 3) {
      return state;
    }

    const newState = { ...state, players: state.players.map(p => ({ ...p })) };
    const currentDarts = [...newState.dartsThrown, dart];
    newState.dartsThrown = currentDarts;
    if (currentDarts.length < 3) {
      return newState;
    }

    return HalveertjiesEngine.resolveTurn(newState);
  },

  endTurn: (state: HalveertjiesState): HalveertjiesState => {
    if (state.phase !== 'PLAY' || state.isFinished) return state;

    const resolved = !state.turnResolved && state.dartsThrown.length > 0
      ? HalveertjiesEngine.resolveTurn(state)
      : state;

    const newState = { ...resolved, players: resolved.players.map(p => ({ ...p })) };
    newState.dartsThrown = [];
    newState.turnResolved = false;

    const nextIdx = (newState.currentTurnIndex + 1) % newState.players.length;
    if (nextIdx === 0) {
      const nextRound = newState.roundIndex + 1;
      if (nextRound >= newState.targets.length) {
        newState.roundIndex = newState.targets.length - 1;
        newState.phase = 'FINISHED';
        newState.isFinished = true;
        newState.winnerId = [...newState.players].sort((a, b) => b.score - a.score)[0]?.id ?? null;
      } else {
        newState.roundIndex = nextRound;
      }
    }
    newState.currentTurnIndex = nextIdx;
    return newState;
  },
};
