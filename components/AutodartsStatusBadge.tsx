// components/AutodartsStatusBadge.tsx
'use client';

import { useState } from 'react';
import { useAutodarts } from '@/lib/hooks/useAutodarts';
import { Target, Zap } from 'lucide-react';

export function AutodartsStatusBadge() {
  const {
    isConnected,
    realtimeConnected,
    realtimeStatus,
    sseConnected,
    lastError,
    bridgeUpdateNeeded,
    lastThrow,
    lastEventTime,
    activeBoardId,
    simulateThrow,
    simulateTakeout,
  } = useAutodarts();
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [lastBenchResult, setLastBenchResult] = useState<string | null>(null);

  const endpointUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/autodarts/throw`
      : 'https://pylkoors-darts.vercel.app/api/autodarts/throw';

  const samplePython = `# ~/bridge.py — Pylkoors Autodarts v2 WebSocket Bridge
import json, os, time, requests, websocket

PYLKOORS_URL = os.getenv("PYLKOORS_URL", "${endpointUrl}")
BOARD_ID = os.getenv("AUTODARTS_BOARD_ID", "${activeBoardId}")
WEBHOOK_SECRET = os.getenv("AUTODARTS_WEBHOOK_SECRET", "")
AUTODARTS_API = os.getenv("AUTODARTS_API", "http://127.0.0.1:3180").rstrip("/")
AUTODARTS_WS = os.getenv("AUTODARTS_WS", "ws://127.0.0.1:3180/api/events")
AUTO_START_BOARD = os.getenv("AUTO_START_BOARD", "1") == "1"
FORCE_BOARD_CYCLE = os.getenv("FORCE_BOARD_CYCLE", "0") == "1"

sent_throw_count = 0
max_throws_seen = 0
pulling_darts = False

def ensure_board_started(force_cycle=False):
    if not AUTO_START_BOARD:
        return
    try:
        if force_cycle:
            print("[BRIDGE] Cycling Autodarts board (stop -> start)...", flush=True)
            requests.put(f"{AUTODARTS_API}/api/stop", timeout=5)
            time.sleep(2)
            r = requests.put(f"{AUTODARTS_API}/api/start", timeout=5)
            print(f"[BRIDGE] Board start -> {r.status_code}", flush=True)
            return

        r = requests.get(f"{AUTODARTS_API}/api/state", timeout=3)
        if r.status_code != 200:
            return
        state = r.json() or {}
        status = str(state.get("status", "")).lower()
        connected = state.get("connected", True)
        if status in ("stopped", "idle", "") or not connected:
            print(f"[BRIDGE] Board status is '{status or 'unknown'}' — starting board...", flush=True)
            sr = requests.put(f"{AUTODARTS_API}/api/start", timeout=5)
            print(f"[BRIDGE] Board start -> {sr.status_code}", flush=True)
    except Exception as e:
        print(f"[BRIDGE] Board start check skipped: {e}", flush=True)

def post_event(payload):
    payload["boardId"] = BOARD_ID
    headers = {"Content-Type": "application/json"}
    if WEBHOOK_SECRET:
        headers["x-autodarts-secret"] = WEBHOOK_SECRET
    try:
        r = requests.post(PYLKOORS_URL, json=payload, headers=headers, timeout=3)
        print(f"[BRIDGE] POST {payload.get('segment') or payload.get('type')} -> {r.status_code} {r.text}", flush=True)
    except Exception as e:
        print(f"[BRIDGE] POST error: {e}", flush=True)

def on_message(ws, raw):
    global sent_throw_count, max_throws_seen, pulling_darts
    try:
        msg = json.loads(raw)
    except Exception:
        return
    if msg.get("type") != "state":
        return
    data = msg.get("data") or {}
    status = str(data.get("status", ""))
    event = str(data.get("event", ""))
    raw_throws = data.get("throws")
    if not isinstance(raw_throws, list):
        return
    throws = raw_throws

    # 1. Only fire TAKEOUT once all darts are removed AND Autodarts exited Takeout
    if len(throws) == 0:
        still_taking_out = (
            status == "Takeout"
            and "finished" not in event.lower()
            and "reset" not in event.lower()
        )
        if still_taking_out:
            return
        if max_throws_seen > 0 or sent_throw_count > 0:
            sent_throw_count = 0
            max_throws_seen = 0
            pulling_darts = False
            post_event({"type": "TAKEOUT", "dartsRemoved": True})
        else:
            pulling_darts = False
        return

    # 2. Lock against phantom throws once darts start being pulled from the board
    if len(throws) < max_throws_seen:
        pulling_darts = True
    max_throws_seen = max(max_throws_seen, len(throws))

    # 3. Always send newly detected throws up to 3 (even if status==Takeout arrived before dart 3)
    if not pulling_darts:
        while sent_throw_count < min(len(throws), 3):
            t = throws[sent_throw_count]
            seg = t.get("segment")
            seg_name = seg.get("name") if isinstance(seg, dict) else (t.get("segmentName") or seg or "MISS")
            sent_throw_count += 1
            post_event({
                "segment": str(seg_name),
                "dartIndex": sent_throw_count,
                "coords": t.get("coords"),
            })
        if sent_throw_count >= 3:
            pulling_darts = True

# Ensure the board starts automatically on cold boot
did_initial_cycle = False
while True:
    try:
        ensure_board_started(force_cycle=FORCE_BOARD_CYCLE and not did_initial_cycle)
        did_initial_cycle = True
        print(f"[BRIDGE] Connecting to {AUTODARTS_WS} -> {PYLKOORS_URL}", flush=True)
        ws = websocket.WebSocketApp(AUTODARTS_WS, on_message=on_message)
        ws.run_forever(ping_interval=15, ping_timeout=5)
    except Exception as e:
        print(f"[BRIDGE] WS error: {e}", flush=True)
    time.sleep(2)
`;

  const copyScript = () => {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(samplePython);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleTestThrow = async (seg: string) => {
    const res = await simulateThrow(seg, 1);
    if (res?.realtime) {
      setLastBenchResult(
        res.realtime.ok
          ? `Server broadcast OK (${res.realtime.status ?? 202})`
          : `Server broadcast FAILED: ${res.realtime.error || res.realtime.status || 'unknown'}`
      );
    }
  };

  const handleTestTakeout = async () => {
    const res = await simulateTakeout();
    if (res?.realtime) {
      setLastBenchResult(
        res.realtime.ok
          ? `Takeout broadcast OK (${res.realtime.status ?? 202})`
          : `Takeout broadcast FAILED: ${res.realtime.error || res.realtime.status || 'unknown'}`
      );
    }
  };

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/80 border border-white/10 hover:border-cyan-500/40 text-xs transition-all shadow-md group"
        title={`Autodarts Board: ${activeBoardId}`}
      >
        <span className="relative flex h-2 w-2">
          {isConnected && (
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          )}
          <span
            className={`relative inline-flex rounded-full h-2 w-2 ${
              isConnected ? 'bg-emerald-500' : 'bg-rose-500/80'
            }`}
          ></span>
        </span>
        <span className="font-bold text-[11px] text-slate-300 group-hover:text-cyan-400 transition-colors uppercase tracking-wider">
          {bridgeUpdateNeeded ? 'Update Pi Bridge' : `Autodarts ${isConnected ? 'Live' : 'Bridge'}`}
        </span>
        {bridgeUpdateNeeded && (
          <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px] border border-amber-400/50 animate-pulse">
            !
          </span>
        )}
        {lastThrow && (
          <span className="ml-1 px-1.5 py-0.5 rounded bg-cyan-950/80 text-cyan-300 font-mono text-[10px] border border-cyan-500/30">
            {lastThrow.raw}
          </span>
        )}
      </button>

      {/* Modal / Flyout Guide & Diagnostics */}
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-slate-950 border-2 border-cyan-500/30 w-full max-w-xl rounded-3xl p-6 shadow-2xl relative overflow-hidden">
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                  <Target className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white uppercase tracking-wider">
                    Raspberry Pi Autodarts Bridge
                  </h3>
                  <p className="text-xs text-slate-400">
                    Direct Webhook / Realtime Pipeline (<span className="text-cyan-400">&lt;50ms latency</span>)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsOpen(false)}
                className="text-slate-400 hover:text-white text-lg p-2 rounded-xl hover:bg-white/5 transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {/* Connection Status Box */}
              <div className="flex items-center justify-between p-4 rounded-2xl bg-black/50 border border-white/5">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-3.5 h-3.5 rounded-full ${
                      isConnected ? 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.8)]' : 'bg-rose-500'
                    }`}
                  />
                  <div>
                    <p className="text-xs font-bold text-white uppercase">
                      {realtimeConnected
                        ? 'Realtime WebSocket Connected'
                        : sseConnected
                        ? `SSE Connected (Realtime: ${realtimeStatus})`
                        : 'Waiting for Raspberry Pi Events'}
                    </p>
                    <p className="text-[10px] text-slate-500 font-mono">
                      Board ID: {activeBoardId}
                    </p>
                    {lastError && (
                      <p className="text-[10px] text-rose-400 font-mono">
                        Realtime error: {lastError}
                      </p>
                    )}
                    <p className="text-[10px] text-slate-500">
                      {lastEventTime
                        ? `Last event received: ${new Date(lastEventTime).toLocaleTimeString()}`
                        : 'No throws recorded this session'}
                    </p>
                  </div>
                </div>
                {lastThrow && (
                  <div className="text-right">
                    <span className="text-[9px] uppercase font-bold text-slate-500 block">Last Dart</span>
                    <span className="text-xl font-black text-cyan-400">{lastThrow.raw}</span>
                  </div>
                )}
              </div>

              {bridgeUpdateNeeded && (
                <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/50 text-amber-200 text-xs leading-relaxed">
                  <p className="font-black uppercase tracking-wider text-amber-300 mb-1">
                    Older ~/bridge.py Detected on Raspberry Pi
                  </p>
                  <p>
                    Your Pi script is dropping the 3rd dart and sending Takeout too early. Copy the updated script below into <code className="font-mono text-amber-100">~/bridge.py</code> on your Raspberry Pi and restart it so all 3 darts register and turns only advance after darts are pulled.
                  </p>
                </div>
              )}

              {/* Target Webhook Endpoint */}
              <div>
                <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider block mb-1">
                  Raspberry Pi POST Webhook Target
                </label>
                <div className="flex items-center gap-2 bg-black/60 p-2.5 rounded-xl border border-white/10 font-mono text-xs text-cyan-300 select-all">
                  <span className="flex-1 truncate">{endpointUrl}</span>
                </div>
              </div>

              {/* Quick Interactive Throw Simulator */}
              <div className="p-4 rounded-2xl bg-cyan-950/20 border border-cyan-500/20">
                <p className="text-[10px] font-black uppercase tracking-wider text-cyan-400 mb-2 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5" /> Throw Pipeline Test Bench
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {['T20', 'T19', 'D16', 'BULL', '25', 'S20', 'MISS'].map((seg) => (
                    <button
                      key={seg}
                      onClick={() => handleTestThrow(seg)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 border border-white/10 hover:border-cyan-400 hover:text-cyan-300 text-xs font-mono font-bold text-slate-300 transition-all active:scale-95"
                    >
                      {seg}
                    </button>
                  ))}
                  <button
                    onClick={handleTestTakeout}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 hover:bg-amber-500/30 text-xs font-bold transition-all active:scale-95 ml-auto"
                  >
                    ↺ Next Turn / Takeout
                  </button>
                </div>
                {lastBenchResult && (
                  <p className="mt-2 text-[10px] font-mono text-cyan-300">
                    {lastBenchResult}
                  </p>
                )}
              </div>

              {/* Raspberry Pi Script Accordion */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                    Raspberry Pi Python Listener Script (~/bridge.py)
                  </span>
                  <button
                    onClick={copyScript}
                    className="text-[10px] font-bold text-cyan-400 hover:underline uppercase"
                  >
                    {copied ? '✓ Copied!' : 'Copy Script'}
                  </button>
                </div>
                <pre className="bg-black/90 p-3 rounded-xl border border-white/10 text-[11px] font-mono text-slate-300 max-h-36 overflow-y-auto leading-relaxed">
                  {samplePython}
                </pre>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setIsOpen(false)}
                className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white uppercase tracking-wider transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
