// lib/engines/brandy.ts
import { Dart } from '@/types/schema';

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
  phase: 'PLAY' | 'FINISHED'; // Simplified: no more roulette or choice
  lastActionSummary: string | null;
  lastActionType: 'OVERPOUR' | 'CAP' | 'POUR' | 'NONE';
  turnLocked?: boolean;
}

export const BrandyEngine = {
  createInitialState: (players: any[]): BrandyState => {
    // RANDOMIZE STARTING PLAYER IMMEDIATELY
    const randomIndex = Math.floor(Math.random() * players.length);

    return {
      players: players.map(p => ({
        id: p.id,
        username: p.username,
        avatar_url: p.avatar_url,
        completedGlasses: 0,
        currentGlassMl: 0,
        totalDarts: 0
      })),
      currentTurnIndex: randomIndex,
      dartsThrown: [],
      targetMl: 500,
      totalGlasses: 4,
      isFinished: false,
      winnerId: null,
      phase: 'PLAY',
      lastActionSummary: null,
      lastActionType: 'NONE'
    };
  },

  handleThrow: (state: BrandyState, dart: Dart): BrandyState => {
    if (state.phase !== 'PLAY' || state.isFinished || state.turnLocked || state.dartsThrown.length >= 3) {
      return state;
    }

    const newState = { ...state, players: state.players.map(p => ({ ...p })) };
    const currentPlayer = newState.players[newState.currentTurnIndex];
    const mlAdded = dart.score * dart.multiplier * 10;
    const newVolume = currentPlayer.currentGlassMl + mlAdded;
    
    currentPlayer.totalDarts += 1;
    newState.lastActionSummary = null;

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
    } 
    else if (newVolume > state.targetMl) {
      currentPlayer.currentGlassMl = Math.floor(currentPlayer.currentGlassMl / 2);
      newState.lastActionSummary = `OVERPOUR! Glass halved to ${currentPlayer.currentGlassMl}ml`;
      newState.lastActionType = 'OVERPOUR';
    } 
    else {
      currentPlayer.currentGlassMl = newVolume;
      newState.lastActionType = 'POUR';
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
    return {
      ...state,
      dartsThrown: [],
      turnLocked: false,
      currentTurnIndex: (state.currentTurnIndex + 1) % state.players.length,
    };
  },
};