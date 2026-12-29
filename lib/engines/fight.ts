// lib/engines/fight.ts
import { Dart } from '@/types/schema';

export interface FightPlayer {
  id: string;
  username: string;
  avatar_url: string;
  lives: number;
  sectors: number[];
  isEliminated: boolean;
  // --- STAT TRACKING ---
  totalDarts: number;
  effectiveDarts: number;
}

export interface FightState {
  players: FightPlayer[];
  currentTurnIndex: number;
  dartsThrown: Dart[];
  isFinished: boolean;
  winnerId: string | null;
  lastAction: { 
    type: 'DAMAGE' | 'HEAL' | 'MISS'; 
    targetId: string | null;
    attackerId?: string | null;
    value: number;
    multiplier?: number;
    eliminated?: boolean;
  } | null;
  phase: 'ASSIGNING' | 'PLAY';
  stageId?: string;
  comboCount?: number;
}

export const FightEngine = {
  createInitialState: (
    players: Array<{ id: string; username: string; avatar_url: string }>,
    stageId?: string
  ): FightState => ({
    players: players.map((p) => ({
      id: p.id,
      username: p.username,
      avatar_url: p.avatar_url,
      lives: 9,
      sectors: [],
      isEliminated: false,
      totalDarts: 0,
      effectiveDarts: 0
    })),
    currentTurnIndex: 0,
    dartsThrown: [],
    isFinished: false,
    winnerId: null,
    lastAction: null,
    phase: 'ASSIGNING',
    stageId,
    comboCount: 0,
  }),

  handleThrow: (state: FightState, dart: Dart): FightState => {
    if (state.isFinished || state.dartsThrown.length >= 3) return state;

    const newState = { ...state, players: state.players.map(p => ({ ...p, sectors: [...p.sectors] })) };
    const currentPlayer = newState.players[newState.currentTurnIndex];
    let action: FightState['lastAction'] = {
      type: 'MISS',
      targetId: null,
      attackerId: currentPlayer.id,
      value: 0,
      multiplier: dart.multiplier,
      eliminated: false,
    };
    let nextCombo = state.comboCount ?? 0;

    // 1. TRACK TOTAL THROWS
    currentPlayer.totalDarts += 1;

    const hitPlayer = newState.players.find(p => p.sectors.includes(dart.score) && !p.isEliminated);

    if (hitPlayer) {
      // 2. TRACK EFFECTIVE THROWS (Hit or Heal)
      currentPlayer.effectiveDarts += 1;

      if (hitPlayer.id === currentPlayer.id) {
        const oldLives = currentPlayer.lives;
        currentPlayer.lives = Math.min(9, currentPlayer.lives + dart.multiplier);
        const gained = currentPlayer.lives - oldLives;
        if (gained > 0) {
          action = {
            type: 'HEAL',
            targetId: currentPlayer.id,
            attackerId: currentPlayer.id,
            value: gained,
            multiplier: dart.multiplier,
            eliminated: false,
          };
        }
        nextCombo = 0;
      } else {
        const oldLives = hitPlayer.lives;
        hitPlayer.lives = Math.max(0, hitPlayer.lives - dart.multiplier);
        const lost = oldLives - hitPlayer.lives;
        const eliminated = hitPlayer.lives === 0;
        if (eliminated) hitPlayer.isEliminated = true;
        nextCombo += 1;
        action = {
          type: 'DAMAGE',
          targetId: hitPlayer.id,
          attackerId: currentPlayer.id,
          value: lost,
          multiplier: dart.multiplier,
          eliminated,
        };
      }
    } else {
      nextCombo = 0;
    }

    const newDarts = [...newState.dartsThrown, dart];
    const alivePlayers = newState.players.filter(p => !p.isEliminated);
    
    if (alivePlayers.length === 1 && newState.players.length > 1) {
      newState.isFinished = true;
      newState.winnerId = alivePlayers[0].id;
    }

    newState.dartsThrown = newDarts;
    newState.lastAction = action;
    newState.comboCount = nextCombo;
    return newState;
  },

  endTurn: (state: FightState): FightState => {
    if (state.isFinished) return state;
    let nextIdx = (state.currentTurnIndex + 1) % state.players.length;
    let guard = 0;
    while (state.players[nextIdx]?.isEliminated && guard < state.players.length) {
      nextIdx = (nextIdx + 1) % state.players.length;
      guard++;
    }
    return {
      ...state,
      dartsThrown: [],
      currentTurnIndex: nextIdx,
      comboCount: 0,
    };
  },
};