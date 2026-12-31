// lib/services/statsService.ts
import { supabase } from '../supabase';

export type RecordType =
  | 'FEWEST_DARTS'
  | 'HIGHEST_SCORE'
  | 'LOWEST_SCORE'
  | 'HIGHEST_CHECKOUT'
  | 'ACCURACY'
  | 'FASTEST_HEIST'
  | 'HIGHEST_CODE'
  | 'MOST_HOLES_IN_ONE'
  | 'BEST_SINGLE_SHOT';

export function formatRecordLabel(type: string): string {
  return String(type || '').replace(/_/g, ' ');
}

export function formatRecordValue(type: string, value: number): string {
  if (type === 'FASTEST_HEIST') {
    const safeSec = Math.max(0, Math.round(Number(value) || 0));
    const mins = Math.floor(safeSec / 60);
    const secs = safeSec % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }
  return String(value);
}

export function getRecordUnit(type: string): string {
  if (type === 'FASTEST_HEIST') return 'Time';
  if (type === 'MOST_HOLES_IN_ONE') return 'Hole in ones';
  if (type.includes('DART')) return 'Darts';
  if (type === 'ACCURACY') return '%';
  if (type === 'HIGHEST_CODE') return 'Code';
  return 'Pts';
}

export const StatsService = {
  async updateRecord(mode: string, type: RecordType, playerId: string, value: number, matchId: string): Promise<boolean> {
    if (!matchId || matchId.startsWith('local-')) return false;
    try {
      // Lower is better for dart count, lowest score, and quickest heist time.
      const isLowerBetter =
        type === 'FEWEST_DARTS' || type === 'LOWEST_SCORE' || type === 'FASTEST_HEIST';
      
      const { data: currentRecord } = await supabase
        .from('game_records')
        .select('value')
        .eq('game_mode', mode)
        .eq('record_type', type)
        .maybeSingle();

      let isNewRecord = false;
      if (!currentRecord) {
        isNewRecord = true;
      } else {
        if (isLowerBetter) {
          if (value < currentRecord.value) isNewRecord = true;
        } else {
          if (value > currentRecord.value) isNewRecord = true;
        }
      }

      if (isNewRecord) {
        const { error } = await supabase
          .from('game_records')
          .upsert({
            game_mode: mode,
            record_type: type,
            player_id: playerId,
            value: value,
            match_id: matchId,
            created_at: new Date().toISOString()
          }, { 
            onConflict: 'game_mode, record_type' 
          });

        if (error) {
          console.error('Stats Error (game_records upsert failed):', error.code, error.message);
          throw error;
        }
        return true; 
      }
      return false;
    } catch (err) {
      console.error("Stats Error:", err);
      return false;
    }
  },

  async getGlobalRecords() {
    const { data } = await supabase
      .from('game_records')
      .select('*, profiles:player_id (username, avatar_url)')
      .order('created_at', { ascending: false });
    return data || [];
  }
};