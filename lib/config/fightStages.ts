export interface FightStage {
  id: 'lantern_courtyard' | 'sunset_palms' | 'neon_rooftop' | 'underground_pit';
  name: string;
  imageUrl: string;
  fallbackGradient: string;
  accentHex: string;
  spotlightClass: string;
  shadowColor: string;
  topScrimClass: string;
  bottomScrimClass: string;
  ambientTintClass: string;
  particleColor: string;
  isLightStage: boolean;
}

export const FIGHT_STAGES: readonly FightStage[] = [
  {
    id: 'lantern_courtyard',
    name: 'Lantern Courtyard',
    imageUrl: '/stages/stage_lantern_courtyard_1798543364137.jpg',
    fallbackGradient: 'radial-gradient(circle at 50% 35%, #5c2414 0%, #1c1020 55%, #07050a 100%)',
    accentHex: '#f59e0b',
    spotlightClass: 'bg-amber-400/30',
    shadowColor: 'rgba(10, 4, 2, 0.72)',
    topScrimClass: 'from-black/80 via-black/35 to-transparent',
    bottomScrimClass: 'from-black/70 via-black/25 to-transparent',
    ambientTintClass: 'bg-amber-500/5',
    particleColor: 'rgba(251, 191, 36, 0.75)',
    isLightStage: false,
  },
  {
    id: 'sunset_palms',
    name: 'Sunset Palms',
    imageUrl: '/stages/stage_sunset_palms_1798543364214.jpg',
    fallbackGradient: 'linear-gradient(180deg, #0b5ed7 0%, #0ea5e9 45%, #d9b578 80%, #8c6239 100%)',
    accentHex: '#fbbf24',
    spotlightClass: 'bg-yellow-300/35',
    shadowColor: 'rgba(42, 28, 12, 0.58)',
    topScrimClass: 'from-slate-950/75 via-slate-900/25 to-transparent',
    bottomScrimClass: 'from-black/55 via-black/15 to-transparent',
    ambientTintClass: 'bg-sky-300/5',
    particleColor: 'rgba(255, 247, 214, 0.8)',
    isLightStage: true,
  },
  {
    id: 'neon_rooftop',
    name: 'Midnight Rooftop',
    imageUrl: '/stages/stage_neon_rooftop_1798543364994.jpg',
    fallbackGradient: 'radial-gradient(circle at 50% 40%, #2c3556 0%, #101426 55%, #04060d 100%)',
    accentHex: '#38bdf8',
    spotlightClass: 'bg-sky-400/30',
    shadowColor: 'rgba(3, 6, 16, 0.78)',
    topScrimClass: 'from-black/80 via-black/35 to-transparent',
    bottomScrimClass: 'from-black/68 via-black/20 to-transparent',
    ambientTintClass: 'bg-indigo-500/8',
    particleColor: 'rgba(186, 230, 253, 0.65)',
    isLightStage: false,
  },
  {
    id: 'underground_pit',
    name: 'Underground Pit',
    imageUrl: '/stages/stage_underground_pit_1798543365924.jpg',
    fallbackGradient: 'radial-gradient(circle at 50% 25%, #5b3b1c 0%, #1d140e 58%, #070504 100%)',
    accentHex: '#f59e0b',
    spotlightClass: 'bg-amber-300/30',
    shadowColor: 'rgba(8, 5, 2, 0.78)',
    topScrimClass: 'from-black/82 via-black/40 to-transparent',
    bottomScrimClass: 'from-black/70 via-black/25 to-transparent',
    ambientTintClass: 'bg-amber-500/8',
    particleColor: 'rgba(253, 224, 155, 0.62)',
    isLightStage: false,
  },
] as const;

export function pickRandomFightStage(excludeId?: string): FightStage {
  const pool = excludeId && FIGHT_STAGES.length > 1
    ? FIGHT_STAGES.filter((s) => s.id !== excludeId)
    : FIGHT_STAGES;
  return pool[Math.floor(Math.random() * pool.length)] ?? FIGHT_STAGES[0];
}

export function getFightStageById(stageId?: string): FightStage {
  if (!stageId) return FIGHT_STAGES[0];
  return FIGHT_STAGES.find((s) => s.id === stageId) ?? FIGHT_STAGES[0];
}
