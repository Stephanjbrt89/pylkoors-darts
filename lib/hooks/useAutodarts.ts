// lib/hooks/useAutodarts.ts
'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { Dart } from '@/types/schema';
import {
  AutodartsEvent,
  AutodartsThrowPayload,
  DEFAULT_AUTODARTS_BOARD_ID,
} from '@/types/autodarts';
import { autodartsPayloadToDart } from '@/lib/engines/autodartsTranslator';
import { supabase } from '@/lib/supabase';

interface UseAutodartsOptions {
  enabled?: boolean;
  boardId?: string;
  matchId?: string;
  onThrow?: (dart: Dart, payload: AutodartsThrowPayload) => void;
  onTakeout?: () => void;
  onReset?: () => void;
  onBoardResetAck?: (ack: { ok: boolean; message?: string; timestamp: number }) => void;
}

interface ManagerState {
  sseConnected: boolean;
  realtimeConnected: boolean;
  realtimeStatus: string;
  lastError: string | null;
  bridgeUpdateNeeded: boolean;
  waitingForTakeout: boolean;
  boardStatus: string | null;
}

type Subscriber = {
  onEvent: (event: AutodartsEvent) => void;
  onState: (state: ManagerState) => void;
};

interface BoardManager {
  boardId: string;
  subscribers: Set<Subscriber>;
  seenEvents: string[];
  lastThrowAt: number | null;
  destroyed: boolean;
  state: ManagerState;
  eventSource: EventSource | null;
  reconnectTimeout: ReturnType<typeof setTimeout> | null;
  realtimeReconnectTimeout: ReturnType<typeof setTimeout> | null;
  realtimeChannel: ReturnType<typeof supabase.channel> | null;
  connectGen: number;
  teardownTimeout: ReturnType<typeof setTimeout> | null;
  emit: (event: AutodartsEvent) => void;
  destroy: () => void;
}

const boardManagers = new Map<string, BoardManager>();
const pendingChannelRemovals = new Map<string, Promise<unknown>>();

function getOrCreateBoardManager(boardId: string): BoardManager {
  const existing = boardManagers.get(boardId);
  if (existing && !existing.destroyed) {
    if (existing.teardownTimeout) {
      clearTimeout(existing.teardownTimeout);
      existing.teardownTimeout = null;
    }
    return existing;
  }

  let notifyStateRef: (patch: Partial<ManagerState>) => void = () => {};

  const manager: BoardManager = {
    boardId,
    subscribers: new Set(),
    seenEvents: [],
    lastThrowAt: null,
    destroyed: false,
    state: {
      sseConnected: false,
      realtimeConnected: false,
      realtimeStatus: 'CONNECTING',
      lastError: null,
      bridgeUpdateNeeded: false,
      waitingForTakeout: false,
      boardStatus: null,
    },
    eventSource: null,
    reconnectTimeout: null,
    realtimeReconnectTimeout: null,
    realtimeChannel: null,
    connectGen: 0,
    teardownTimeout: null,
    emit(data: AutodartsEvent) {
      if ('eventId' in data && data.eventId) {
        if (manager.seenEvents.includes(data.eventId)) return;
        manager.seenEvents = [...manager.seenEvents.slice(-99), data.eventId];
      }

      if (data.type === 'BOARD_STATUS') {
        notifyStateRef({
          waitingForTakeout: Boolean(data.waitingTakeout),
          boardStatus: data.status || null,
        });
        return;
      }

      if (data.type === 'THROW') {
        manager.lastThrowAt = Date.now();
        if (manager.state.waitingForTakeout) {
          notifyStateRef({ waitingForTakeout: false, boardStatus: 'throw' });
        }
      } else if (data.type === 'TAKEOUT') {
        if (data.dartsRemoved) {
          if (manager.state.bridgeUpdateNeeded || manager.state.waitingForTakeout) {
            notifyStateRef({
              bridgeUpdateNeeded: false,
              waitingForTakeout: false,
              boardStatus: 'throw',
            });
          }
        } else if (manager.lastThrowAt && Date.now() - manager.lastThrowAt < 2000) {
          notifyStateRef({ bridgeUpdateNeeded: true });
          return;
        }
      } else if (data.type === 'BOARD_RESET_ACK' && data.ok) {
        notifyStateRef({ waitingForTakeout: false, boardStatus: 'throw' });
      }

      manager.subscribers.forEach((sub) => {
        try {
          sub.onEvent(data);
        } catch (err) {
          console.error('Autodarts subscriber error:', err);
        }
      });
    },
    destroy() {
      manager.destroyed = true;
      manager.connectGen += 1;
      if (manager.reconnectTimeout) {
        clearTimeout(manager.reconnectTimeout);
        manager.reconnectTimeout = null;
      }
      if (manager.realtimeReconnectTimeout) {
        clearTimeout(manager.realtimeReconnectTimeout);
        manager.realtimeReconnectTimeout = null;
      }
      if (manager.eventSource) {
        manager.eventSource.close();
        manager.eventSource = null;
      }
      if (manager.realtimeChannel) {
        const ch = manager.realtimeChannel;
        manager.realtimeChannel = null;
        const removal = supabase.removeChannel(ch).catch(() => {});
        pendingChannelRemovals.set(boardId, removal);
        void removal.finally(() => {
          if (pendingChannelRemovals.get(boardId) === removal) {
            pendingChannelRemovals.delete(boardId);
          }
        });
      }
      if (boardManagers.get(boardId) === manager) {
        boardManagers.delete(boardId);
      }
    },
  };

  const notifyState = (patch: Partial<ManagerState>) => {
    manager.state = { ...manager.state, ...patch };
    manager.subscribers.forEach((sub) => sub.onState(manager.state));
  };
  notifyStateRef = notifyState;

  function connectSSE() {
    if (!boardManagers.has(boardId)) return;
    try {
      const es = new EventSource('/api/autodarts/events');
      manager.eventSource = es;

      es.onopen = () => notifyState({ sseConnected: true });

      es.onmessage = (msg) => {
        if (!msg.data) return;
        try {
          const data: AutodartsEvent | { type: 'CONNECTED' } = JSON.parse(msg.data);
          if (data.type === 'CONNECTED') {
            notifyState({ sseConnected: true });
            return;
          }
          manager.emit(data);
        } catch (err) {
          console.error('Failed to parse Autodarts SSE event:', err);
        }
      };

      es.onerror = () => {
        notifyState({ sseConnected: false });
        es.close();
        if (boardManagers.has(boardId)) {
          manager.reconnectTimeout = setTimeout(connectSSE, 3000);
        }
      };
    } catch {
      notifyState({ sseConnected: false });
      manager.reconnectTimeout = setTimeout(connectSSE, 3000);
    }
  }

  connectSSE();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (supabaseUrl && supabaseKey) {
    const topic = `autodarts-board:${boardId}`;
    const connectRealtime = async () => {
      if (manager.destroyed) return;
      const myGen = ++manager.connectGen;
      if (manager.realtimeReconnectTimeout) {
        clearTimeout(manager.realtimeReconnectTimeout);
        manager.realtimeReconnectTimeout = null;
      }

      // Wait for any previous async removeChannel for this same topic to settle cleanly
      const pending = pendingChannelRemovals.get(boardId);
      if (pending) {
        await pending.catch(() => {});
        if (manager.destroyed || manager.connectGen !== myGen) return;
      }

      // Remove any orphaned channel sharing the same topic before subscribing fresh
      if (manager.realtimeChannel) {
        const old = manager.realtimeChannel;
        manager.realtimeChannel = null;
        await supabase.removeChannel(old).catch(() => {});
        if (manager.destroyed || manager.connectGen !== myGen) return;
      }
      const existingChannels = supabase
        .getChannels()
        .filter((c) => c.topic === `realtime:${topic}` && c !== manager.realtimeChannel);
      if (existingChannels.length > 0) {
        await Promise.all(existingChannels.map((c) => supabase.removeChannel(c).catch(() => {})));
        if (manager.destroyed || manager.connectGen !== myGen) return;
      }

      const channel = supabase
        .channel(topic, {
          config: { broadcast: { self: true } },
        })
        .on('broadcast', { event: 'autodarts' }, ({ payload }) => {
          if (payload && !manager.destroyed && manager.realtimeChannel === channel) {
            manager.emit(payload as AutodartsEvent);
          }
        })
        .subscribe((status, err) => {
          if (manager.destroyed || manager.connectGen !== myGen || manager.realtimeChannel !== channel) return;
          notifyState({
            realtimeConnected: status === 'SUBSCRIBED',
            realtimeStatus: status,
            lastError: err ? err.message : status === 'SUBSCRIBED' ? null : manager.state.lastError,
          });
          if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            if (!manager.realtimeReconnectTimeout) {
              manager.realtimeReconnectTimeout = setTimeout(() => {
                manager.realtimeReconnectTimeout = null;
                void connectRealtime();
              }, 2000);
            }
          }
        });

      manager.realtimeChannel = channel;
    };

    void connectRealtime();
  } else {
    notifyState({
      realtimeConnected: false,
      realtimeStatus: 'UNCONFIGURED',
    });
  }

  boardManagers.set(boardId, manager);
  return manager;
}

export function useAutodarts(options: UseAutodartsOptions = {}) {
  const {
    enabled = true,
    boardId = DEFAULT_AUTODARTS_BOARD_ID,
    matchId,
    onThrow,
    onTakeout,
    onReset,
    onBoardResetAck,
  } = options;

  const [transportState, setTransportState] = useState<ManagerState>({
    sseConnected: false,
    realtimeConnected: false,
    realtimeStatus: 'CONNECTING',
    lastError: null,
    bridgeUpdateNeeded: false,
    waitingForTakeout: false,
    boardStatus: null,
  });
  const [lastThrow, setLastThrow] = useState<Dart | null>(null);
  const [lastEventTime, setLastEventTime] = useState<number | null>(null);
  const [activeBoardId, setActiveBoardId] = useState<string>(boardId);
  const [lastResetAck, setLastResetAck] = useState<{
    ok: boolean;
    message?: string;
    timestamp: number;
  } | null>(null);

  const isConnected = transportState.realtimeConnected || transportState.sseConnected;

  // Store latest callbacks in refs to avoid resubscribing on state renders
  const onThrowRef = useRef(onThrow);
  const onTakeoutRef = useRef(onTakeout);
  const onResetRef = useRef(onReset);
  const onBoardResetAckRef = useRef(onBoardResetAck);
  const matchIdRef = useRef(matchId);

  useEffect(() => {
    onThrowRef.current = onThrow;
    onTakeoutRef.current = onTakeout;
    onResetRef.current = onReset;
    onBoardResetAckRef.current = onBoardResetAck;
    matchIdRef.current = matchId;
  });

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    let cancelled = false;
    const manager = getOrCreateBoardManager(boardId);

    const subscriber: Subscriber = {
      onState: (next) => {
        if (!cancelled) setTransportState(next);
      },
      onEvent: (data) => {
        if (
          matchIdRef.current &&
          'matchId' in data &&
          data.matchId &&
          data.matchId !== matchIdRef.current
        ) {
          return;
        }

        if (data.type === 'BOARD_RESET' || data.type === 'BOARD_STATUS') {
          return;
        }
        if (data.type === 'BOARD_RESET_ACK') {
          const ack = {
            ok: data.ok,
            message: data.message,
            timestamp: data.timestamp || Date.now(),
          };
          setLastResetAck(ack);
          onBoardResetAckRef.current?.(ack);
          return;
        }

        setLastEventTime(Date.now());
        if ('boardId' in data && data.boardId) {
          setActiveBoardId(data.boardId);
        }

        if (data.type === 'THROW') {
          const dart = autodartsPayloadToDart(data);
          setLastThrow(dart);
          onThrowRef.current?.(dart, data);
        } else if (data.type === 'TAKEOUT') {
          onTakeoutRef.current?.();
        } else if (data.type === 'RESET' || data.type === 'UNDO') {
          onResetRef.current?.();
        }
      },
    };

    manager.subscribers.add(subscriber);
    queueMicrotask(() => {
      if (!cancelled) setTransportState(manager.state);
    });

    return () => {
      cancelled = true;
      manager.subscribers.delete(subscriber);
      if (manager.subscribers.size === 0) {
        // Keep the board connection warm across quick page switches (Menu -> Squad -> Game)
        manager.teardownTimeout = setTimeout(() => {
          if (manager.subscribers.size === 0) {
            manager.destroy();
          }
        }, 15000);
      }
    };
  }, [enabled, boardId]);

  const simulateThrow = useCallback(
    async (segment: string, dartIndex: 1 | 2 | 3 = 1) => {
      try {
        const res = await fetch('/api/autodarts/throw', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            boardId,
            segment,
            dartIndex,
            matchId: matchIdRef.current,
          }),
        });
        const json = await res.json();
        if (json?.event) {
          boardManagers.get(boardId)?.emit(json.event as AutodartsEvent);
        }
        return json;
      } catch (err) {
        console.error('Simulate throw failed:', err);
      }
    },
    [boardId]
  );

  const simulateTakeout = useCallback(async () => {
    try {
      const res = await fetch('/api/autodarts/throw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'TAKEOUT',
          dartsRemoved: true,
          boardId,
          matchId: matchIdRef.current,
        }),
      });
      const json = await res.json();
      if (json?.event) {
        boardManagers.get(boardId)?.emit(json.event as AutodartsEvent);
      }
      return json;
    } catch (err) {
      console.error('Simulate takeout failed:', err);
    }
  }, [boardId]);

  const resetPiBoard = useCallback(async () => {
    try {
      const res = await fetch('/api/autodarts/throw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'BOARD_RESET',
          boardId,
        }),
      });
      const json = await res.json();
      return json;
    } catch (err) {
      console.error('Reset Pi board failed:', err);
      return { ok: false, error: err instanceof Error ? err.message : 'Request failed' };
    }
  }, [boardId]);

  return {
    isConnected,
    sseConnected: transportState.sseConnected,
    realtimeConnected: transportState.realtimeConnected,
    realtimeStatus: transportState.realtimeStatus,
    lastError: transportState.lastError,
    bridgeUpdateNeeded: transportState.bridgeUpdateNeeded,
    waitingForTakeout: transportState.waitingForTakeout,
    boardStatus: transportState.boardStatus,
    lastThrow,
    lastEventTime,
    lastResetAck,
    activeBoardId,
    simulateThrow,
    simulateTakeout,
    resetPiBoard,
  };
}
