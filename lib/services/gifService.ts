// lib/services/gifService.ts
export type ReactionCategory = 'BOOM' | 'BUST' | 'ELIMINATED' | 'WINNER' | 'RECORD';

const REACTION_POOLS: Record<ReactionCategory, readonly string[]> = {
  BOOM: [
    '/reactions/boom.gif',
    '/reactions/boom_1.gif',
    '/reactions/boom_2.gif',
    '/reactions/boom_3.gif',
    '/reactions/boom_4.gif',
    '/reactions/boom_5.gif',
    '/reactions/boom_6.gif',
  ],
  BUST: [
    '/reactions/bust.gif',
    '/reactions/bust_1.gif',
    '/reactions/bust_2.gif',
    '/reactions/bust_3.gif',
    '/reactions/bust_4.gif',
    '/reactions/bust_5.gif',
  ],
  ELIMINATED: [
    '/reactions/eliminated.gif',
    '/reactions/eliminated_1.gif',
    '/reactions/eliminated_2.gif',
    '/reactions/eliminated_3.gif',
    '/reactions/eliminated_4.gif',
    '/reactions/eliminated_5.gif',
    '/reactions/eliminated_6.gif',
  ],
  WINNER: [
    '/reactions/winner.gif',
    '/reactions/winner_1.gif',
    '/reactions/winner_2.gif',
    '/reactions/winner_3.gif',
    '/reactions/winner_4.gif',
    '/reactions/winner_5.gif',
  ],
  RECORD: [
    '/reactions/record.gif',
    '/reactions/record_1.gif',
    '/reactions/record_2.gif',
    '/reactions/record_3.gif',
    '/reactions/record_4.gif',
    '/reactions/record_5.gif',
  ],
};

interface ShuffleState {
  bags: Partial<Record<ReactionCategory, string[]>>;
  lastShown: Partial<Record<ReactionCategory, string>>;
}

const STORAGE_KEY = 'pylkoors_gif_shuffle_v1';
const memoryState: ShuffleState = { bags: {}, lastShown: {} };

function readShuffleState(): ShuffleState {
  if (typeof window === 'undefined') return memoryState;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return memoryState;
    const parsed = JSON.parse(raw) as Partial<ShuffleState>;
    return {
      bags: parsed.bags && typeof parsed.bags === 'object' ? { ...parsed.bags } : {},
      lastShown: parsed.lastShown && typeof parsed.lastShown === 'object' ? { ...parsed.lastShown } : {},
    };
  } catch {
    return memoryState;
  }
}

function writeShuffleState(state: ShuffleState): void {
  memoryState.bags = state.bags;
  memoryState.lastShown = state.lastShown;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota/privacy mode errors; in-memory state still shuffles cleanly
  }
}

function fisherYatesShuffle(items: string[]): string[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const GifService = {
  getRandomGifUrl: (category: ReactionCategory): string => {
    const pool = REACTION_POOLS[category];
    const allowed = new Set(pool);
    const state = readShuffleState();

    // Keep only valid URLs still in the pool
    let bag = (state.bags[category] || []).filter((url) => allowed.has(url));
    const last = state.lastShown[category];

    if (bag.length === 0) {
      bag = fisherYatesShuffle([...pool]);
      // Prevent back-to-back repeats across reshuffles
      if (bag.length > 1 && last && bag[0] === last) {
        const swapIdx = 1 + Math.floor(Math.random() * (bag.length - 1));
        [bag[0], bag[swapIdx]] = [bag[swapIdx], bag[0]];
      }
    }

    const nextUrl = bag.shift() || pool[0];
    state.bags[category] = bag;
    state.lastShown[category] = nextUrl;
    writeShuffleState(state);

    return nextUrl;
  },

  resetShuffle: (category?: ReactionCategory): void => {
    const state = readShuffleState();
    if (category) {
      delete state.bags[category];
      delete state.lastShown[category];
    } else {
      state.bags = {};
      state.lastShown = {};
    }
    writeShuffleState(state);
  },
};