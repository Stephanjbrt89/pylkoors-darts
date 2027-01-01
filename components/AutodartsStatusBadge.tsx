// components/AutodartsStatusBadge.tsx
'use client';

import { useEffect, useRef, useState } from 'react';
import { useAutodarts } from '@/lib/hooks/useAutodarts';
import { RotateCcw, Target, Zap } from 'lucide-react';

export function AutodartsStatusBadge() {
  const [resetState, setResetState] = useState<'idle' | 'sending' | 'ok' | 'error'>('idle');
  const [resetStatusText, setResetStatusText] = useState<string | null>(null);
  const resetTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    isConnected,
    realtimeConnected,
    realtimeStatus,
    sseConnected,
    lastError,
    bridgeUpdateNeeded,
    waitingForTakeout,
    boardStatus,
    lastThrow,
    lastEventTime,
    activeBoardId,
    simulateThrow,
    simulateTakeout,
    resetPiBoard,
  } = useAutodarts({
    onBoardResetAck: (ack) => {
      if (resetTimeoutRef.current) {
        clearTimeout(resetTimeoutRef.current);
        resetTimeoutRef.current = null;
      }
      if (ack.ok) {
        setResetState('ok');
        setResetStatusText(ack.message || 'Pi board reset OK');
      } else {
        setResetState('error');
        setResetStatusText(ack.message || 'Pi board reset failed');
      }
      resetTimeoutRef.current = setTimeout(() => {
        setResetState('idle');
        setResetStatusText(null);
      }, 4500);
    },
  });
  const [isOpen, setIsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedSetup, setCopiedSetup] = useState(false);
  const [lastBenchResult, setLastBenchResult] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimeoutRef.current) clearTimeout(resetTimeoutRef.current);
    };
  }, []);

  const endpointUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/autodarts/throw`
      : 'https://pylkoors-darts.vercel.app/api/autodarts/throw';

  const samplePython = `# ~/bridge.py — Pylkoors Always-On Autodarts v2 Bridge
import json, os, threading, time, requests, websocket

PYLKOORS_URL = os.getenv("PYLKOORS_URL", "${endpointUrl}")
BOARD_ID = os.getenv("AUTODARTS_BOARD_ID", "${activeBoardId}")
WEBHOOK_SECRET = os.getenv("AUTODARTS_WEBHOOK_SECRET", "")
AUTODARTS_API = os.getenv("AUTODARTS_API", "http://127.0.0.1:3180").rstrip("/")
AUTODARTS_WS = os.getenv("AUTODARTS_WS", "ws://127.0.0.1:3180/api/events")
AUTO_START_BOARD = os.getenv("AUTO_START_BOARD", "1") == "1"
WATCHDOG_INTERVAL_SEC = float(os.getenv("WATCHDOG_INTERVAL_SEC", "5"))
START_COOLDOWN_SEC = float(os.getenv("START_COOLDOWN_SEC", "8"))
TAKEOUT_STUCK_SEC = float(os.getenv("TAKEOUT_STUCK_SEC", "12"))
RESET_COOLDOWN_SEC = float(os.getenv("RESET_COOLDOWN_SEC", "12"))

STOPPED_STATES = ("stopped", "stop", "idle", "paused", "off", "inactive", "")

sent_throw_count = 0
sent_throw_sigs = []
max_throws_seen = 0
pulling_darts = False
last_reported_takeout = None
last_start_attempt = 0.0
last_reset_attempt = 0.0
takeout_empty_since = None
ws_takeout_empty_since = None
start_lock = threading.Lock()

def try_start_detection():
    # Newer Autodarts v2 uses PUT /api/detection/start; classic uses PUT /api/start
    candidates = [
        ("PUT", "/api/detection/start"),
        ("PUT", "/api/start"),
        ("POST", "/api/detection/start"),
        ("POST", "/api/start"),
    ]
    for method, path in candidates:
        try:
            url = f"{AUTODARTS_API}{path}"
            sr = requests.request(method, url, timeout=5)
            print(f"[BRIDGE] {method} {path} -> {sr.status_code}", flush=True)
            if 200 <= sr.status_code < 300:
                return True
        except Exception as e:
            print(f"[BRIDGE] {method} {path} error: {e}", flush=True)
    return False

def try_reset_board():
    for method, path in (("POST", "/api/reset"), ("PUT", "/api/reset"), ("POST", "/api/detection/reset"), ("PUT", "/api/detection/reset")):
        try:
            url = f"{AUTODARTS_API}{path}"
            sr = requests.request(method, url, timeout=5)
            print(f"[BRIDGE] {method} {path} -> {sr.status_code}", flush=True)
            if 200 <= sr.status_code < 300:
                return True, f"{method} {path} -> {sr.status_code}"
        except Exception as e:
            print(f"[BRIDGE] {method} {path} error: {e}", flush=True)
    return False, "No reset endpoint responded 2xx"

def ensure_board_started(force=False):
    global last_start_attempt, last_reset_attempt, takeout_empty_since
    if not AUTO_START_BOARD:
        return
    if not start_lock.acquire(blocking=False):
        return
    try:
        now = time.monotonic()
        r = requests.get(f"{AUTODARTS_API}/api/state", timeout=3)
        if r.status_code != 200:
            return
        state = r.json() or {}
        status = str(state.get("status", "")).strip().lower()
        running = state.get("running")
        raw_throws = state.get("throws")
        throws = raw_throws if isinstance(raw_throws, list) else []

        # Never interrupt calibration or startup
        if "calibrating" in status or "starting" in status:
            takeout_empty_since = None
            return

        # 1. Auto-start if detection is stopped (handles running: false and stopped statuses)
        is_stopped = (
            running is False
            or state.get("stopped") is True
            or (status in STOPPED_STATES and running is not True)
        )
        if is_stopped:
            takeout_empty_since = None
            if force or (now - last_start_attempt) >= START_COOLDOWN_SEC:
                last_start_attempt = now
                print(f"[BRIDGE] Board status='{status or 'empty'}' running={running} — auto-starting detection...", flush=True)
                try_start_detection()
            return

        # 2. Auto-recover if stuck in takeoutInProgress with 0 darts on the board
        if "takeout" in status and len(throws) == 0:
            if takeout_empty_since is None:
                takeout_empty_since = now
                print(f"[BRIDGE] Board in '{status}' with 0 throws — watching for {int(TAKEOUT_STUCK_SEC)}s...", flush=True)
            else:
                elapsed = now - takeout_empty_since
                if elapsed >= TAKEOUT_STUCK_SEC and (now - last_reset_attempt) >= RESET_COOLDOWN_SEC:
                    last_reset_attempt = now
                    takeout_empty_since = None
                    print(f"[BRIDGE] Stuck in '{status}' with 0 throws for {int(elapsed)}s — resetting board...", flush=True)
                    try_reset_board()
            return

        takeout_empty_since = None
    except Exception as e:
        print(f"[BRIDGE] Watchdog check skipped: {e}", flush=True)
    finally:
        start_lock.release()

def watchdog_loop():
    while True:
        ensure_board_started()
        time.sleep(WATCHDOG_INTERVAL_SEC)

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

def on_open(ws):
    print("[BRIDGE] Connected to Autodarts WS — checking detection state...", flush=True)
    threading.Thread(target=ensure_board_started, kwargs={"force": True}, daemon=True).start()

def extract_coords(t):
    raw = t.get("coords")
    if isinstance(raw, dict) and isinstance(raw.get("x"), (int, float)) and isinstance(raw.get("y"), (int, float)):
        return {"x": float(raw["x"]), "y": float(raw["y"])}
    cx = t.get("coordsX")
    cy = t.get("coordsY")
    if isinstance(cx, (int, float)) and isinstance(cy, (int, float)):
        return {"x": float(cx), "y": float(cy)}
    return None

def throw_sig(t):
    seg = t.get("segment")
    seg_name = seg.get("name") if isinstance(seg, dict) else (t.get("segmentName") or seg or "MISS")
    coords = extract_coords(t)
    return (
        str(seg_name),
        round(coords["x"], 3) if coords else None,
        round(coords["y"], 3) if coords else None,
    )

def report_takeout_status(status, waiting_takeout):
    global last_reported_takeout
    if last_reported_takeout == waiting_takeout:
        return
    last_reported_takeout = waiting_takeout
    threading.Thread(
        target=post_event,
        args=({"type": "BOARD_STATUS", "status": str(status), "waitingTakeout": bool(waiting_takeout)},),
        daemon=True,
    ).start()

def on_message(ws, raw):
    global sent_throw_count, sent_throw_sigs, max_throws_seen, pulling_darts, ws_takeout_empty_since, last_reported_takeout
    try:
        msg = json.loads(raw)
    except Exception:
        return
    if msg.get("type") != "state":
        return
    data = msg.get("data") or {}
    status = str(data.get("status", ""))
    event = str(data.get("event", ""))

    status_lower = status.strip().lower()
    event_lower = event.strip().lower()
    is_takeout_state = (
        "takeout" in status_lower
        and "finished" not in event_lower
        and "reset" not in event_lower
    )
    report_takeout_status(status, is_takeout_state)
    # Keep Autodarts active immediately if it flips back to stopped
    if data.get("running") is False or (status_lower in STOPPED_STATES and data.get("running") is not True):
        threading.Thread(target=ensure_board_started, daemon=True).start()

    raw_throws = data.get("throws")
    if not isinstance(raw_throws, list):
        return
    throws = raw_throws

    # 1. Fire TAKEOUT once all darts are removed (with 2.5s fallback if status stays in Takeout)
    if len(throws) == 0:
        still_taking_out = (
            "takeout" in status_lower
            and "finished" not in event_lower
            and "reset" not in event_lower
        )
        if still_taking_out:
            now_mono = time.monotonic()
            if ws_takeout_empty_since is None:
                ws_takeout_empty_since = now_mono
                return
            if (now_mono - ws_takeout_empty_since) < 2.5:
                return
            print("[BRIDGE] Takeout stayed empty >= 2.5s — forcing TAKEOUT & unlocking throws", flush=True)
        ws_takeout_empty_since = None
        if max_throws_seen > 0 or sent_throw_count > 0:
            sent_throw_count = 0
            sent_throw_sigs = []
            max_throws_seen = 0
            pulling_darts = False
            last_reported_takeout = False
            post_event({"type": "TAKEOUT", "dartsRemoved": True})
        else:
            pulling_darts = False
        return

    ws_takeout_empty_since = None
    curr_sigs = [throw_sig(t) for t in throws]

    # Do not replay stale darts if bridge restarted while Autodarts is stuck in takeoutInProgress
    if "takeout" in status_lower and sent_throw_count == 0 and len(throws) >= 3 and not pulling_darts:
        pulling_darts = True
        max_throws_seen = len(throws)
        print(f"[BRIDGE] Waiting for takeout/reset — Autodarts has {len(throws)} old darts in '{status}'", flush=True)
        return

    # 2. Recover cleanly if an empty frame was missed and a brand-new turn started
    #    (never confuse pulling 1 dart out of 3 with a new throw!)
    is_new_turn_after_missed_empty = (
        "takeout" not in status_lower
        and sent_throw_count > 0
        and len(throws) < sent_throw_count
        and curr_sigs[0] not in sent_throw_sigs
    )
    if "takeout" not in status_lower and (
        "takeout finished" in event_lower
        or "reset" in event_lower
        or is_new_turn_after_missed_empty
    ):
        print(f"[BRIDGE] New turn detected (throws={len(throws)}, prev_sent={sent_throw_count}, status='{status}') — unlocking", flush=True)
        sent_throw_count = 0
        sent_throw_sigs = []
        max_throws_seen = len(throws)
        pulling_darts = False
    elif len(throws) < max_throws_seen:
        # Lock against phantom throws once darts start being pulled from the board
        pulling_darts = True
    max_throws_seen = max(max_throws_seen, len(throws))

    # 3. Always send newly detected throws up to 3 (even if status==Takeout arrived before dart 3)
    if not pulling_darts:
        while sent_throw_count < min(len(throws), 3):
            t = throws[sent_throw_count]
            sig = curr_sigs[sent_throw_count]
            sent_throw_count += 1
            sent_throw_sigs.append(sig)
            post_event({
                "segment": sig[0],
                "dartIndex": sent_throw_count,
                "coords": extract_coords(t),
            })
        if sent_throw_count >= 3:
            pulling_darts = True

def perform_remote_reset():
    global sent_throw_count, sent_throw_sigs, max_throws_seen, pulling_darts, ws_takeout_empty_since, takeout_empty_since, last_reported_takeout
    print("[BRIDGE] Remote BOARD_RESET received — resetting local Autodarts board...", flush=True)
    ok, msg = try_reset_board()
    sent_throw_count = 0
    sent_throw_sigs = []
    max_throws_seen = 0
    pulling_darts = False
    ws_takeout_empty_since = None
    takeout_empty_since = None
    if ok:
        last_reported_takeout = False
    post_event({"type": "BOARD_RESET_ACK", "ok": ok, "message": msg})

def command_ws_loop():
    base_url = PYLKOORS_URL.split("/api/autodarts/throw")[0].rstrip("/")
    config_url = f"{base_url}/api/autodarts/config"
    while True:
        try:
            r = requests.get(config_url, timeout=5)
            if r.status_code != 200:
                time.sleep(10)
                continue
            cfg = r.json() or {}
            sb_url = str(cfg.get("supabaseUrl", "")).rstrip("/")
            sb_key = str(cfg.get("supabaseAnonKey", ""))
            if not sb_url or not sb_key:
                time.sleep(15)
                continue

            ws_base = sb_url.replace("https://", "wss://").replace("http://", "ws://")
            sb_ws_url = f"{ws_base}/realtime/v1/websocket?apikey={sb_key}&vsn=1.0.0"
            topic = f"realtime:autodarts-board:{BOARD_ID}"
            stop_hb = threading.Event()
            ref_num = [1]

            def on_sb_open(cws):
                join_msg = {
                    "topic": topic,
                    "event": "phx_join",
                    "payload": {"config": {"broadcast": {"self": True, "ack": False}}},
                    "ref": str(ref_num[0]),
                }
                ref_num[0] += 1
                cws.send(json.dumps(join_msg))
                print(f"[BRIDGE] Listening for remote reset on {topic}", flush=True)

                def heartbeat():
                    while not stop_hb.wait(25):
                        try:
                            cws.send(json.dumps({
                                "topic": "phoenix",
                                "event": "heartbeat",
                                "payload": {},
                                "ref": str(ref_num[0]),
                            }))
                            ref_num[0] += 1
                        except Exception:
                            break
                threading.Thread(target=heartbeat, daemon=True).start()

            def on_sb_message(cws, raw):
                try:
                    msg = json.loads(raw)
                except Exception:
                    return
                if msg.get("event") != "broadcast":
                    return
                outer = msg.get("payload") or {}
                if outer.get("event") != "autodarts":
                    return
                inner = outer.get("payload") or {}
                if inner.get("type") == "BOARD_RESET":
                    threading.Thread(target=perform_remote_reset, daemon=True).start()

            def on_sb_close(cws, *args):
                stop_hb.set()

            cws = websocket.WebSocketApp(
                sb_ws_url,
                on_open=on_sb_open,
                on_message=on_sb_message,
                on_close=on_sb_close,
            )
            cws.run_forever(ping_interval=30, ping_timeout=10)
            stop_hb.set()
        except Exception as e:
            print(f"[BRIDGE] Command WS error: {e}", flush=True)
        time.sleep(5)

# Run continuous watchdog thread so Autodarts stays active whenever the Pi is on
if AUTO_START_BOARD:
    threading.Thread(target=watchdog_loop, daemon=True).start()

# Listen for 1-click remote Reset Pi Board commands from the Pylkoors UI
threading.Thread(target=command_ws_loop, daemon=True).start()

while True:
    try:
        print(f"[BRIDGE] Connecting to {AUTODARTS_WS} -> {PYLKOORS_URL}", flush=True)
        ws = websocket.WebSocketApp(AUTODARTS_WS, on_open=on_open, on_message=on_message)
        ws.run_forever(ping_interval=15, ping_timeout=5)
    except Exception as e:
        print(f"[BRIDGE] WS error: {e}", flush=True)
    time.sleep(2)
`;

  const systemdSetup = `sudo tee /etc/systemd/system/pylkoors-bridge.service > /dev/null <<EOF
[Unit]
Description=Pylkoors Always-On Autodarts Bridge
After=network-online.target autodarts.service
Wants=network-online.target

[Service]
Type=simple
User=$USER
WorkingDirectory=$HOME
ExecStart=/usr/bin/python3 $HOME/bridge.py
Restart=always
RestartSec=3
Environment=AUTO_START_BOARD=1

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload && sudo systemctl enable pylkoors-bridge && sudo systemctl restart pylkoors-bridge
sudo systemctl status pylkoors-bridge --no-pager`;

  const copyScript = () => {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(samplePython);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const copySetup = () => {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(systemdSetup);
      setCopiedSetup(true);
      setTimeout(() => setCopiedSetup(false), 2000);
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

  const handleResetPiBoard = async () => {
    if (resetTimeoutRef.current) clearTimeout(resetTimeoutRef.current);
    setResetState('sending');
    setResetStatusText('Sending reset command to Pi...');
    const res = await resetPiBoard();
    if (!res?.ok) {
      setResetState('error');
      setResetStatusText(res?.error || 'Could not send reset command');
      resetTimeoutRef.current = setTimeout(() => {
        setResetState('idle');
        setResetStatusText(null);
      }, 4500);
      return;
    }
    if (res?.realtime && !res.realtime.ok) {
      setResetState('error');
      setResetStatusText(`Broadcast failed: ${res.realtime.error || res.realtime.status || 'unknown'}`);
      return;
    }
    resetTimeoutRef.current = setTimeout(() => {
      setResetState('error');
      setResetStatusText('No reply from Pi yet — update ~/bridge.py to enable remote reset');
    }, 5000);
  };

  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  const effectivelyLive = isLocalHost ? isConnected : realtimeConnected;
  const realtimeDegraded = !isLocalHost && !realtimeConnected;
  const showYellowTakeout = effectivelyLive && waitingForTakeout;

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-900/80 border text-xs transition-all shadow-md group ${
          showYellowTakeout
            ? 'border-yellow-400/70 hover:border-yellow-300'
            : 'border-white/10 hover:border-cyan-500/40'
        }`}
        title={`Autodarts Board: ${activeBoardId} (${showYellowTakeout ? boardStatus || 'takeout' : realtimeStatus})`}
      >
        <span className="relative flex h-2 w-2">
          {showYellowTakeout ? (
            <>
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-yellow-300 opacity-90"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-yellow-400 animate-pulse"></span>
            </>
          ) : (
            <>
              {effectivelyLive && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              )}
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  effectivelyLive ? 'bg-emerald-500' : realtimeDegraded && sseConnected ? 'bg-amber-400' : 'bg-rose-500/80'
                }`}
              ></span>
            </>
          )}
        </span>
        <span
          className={`font-bold text-[11px] transition-colors uppercase tracking-wider ${
            showYellowTakeout
              ? 'text-yellow-300 animate-pulse'
              : 'text-slate-300 group-hover:text-cyan-400'
          }`}
        >
          {bridgeUpdateNeeded
            ? 'Update Pi Bridge'
            : showYellowTakeout
              ? 'Takeout'
              : effectivelyLive
                ? 'Autodarts Live'
                : realtimeDegraded && sseConnected
                  ? `Autodarts ${realtimeStatus}`
                  : 'Autodarts Bridge'}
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
          <div className="bg-slate-950 border-2 border-cyan-500/30 w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl p-6 shadow-2xl relative">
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

              {showYellowTakeout && (
                <div className="p-3.5 rounded-2xl bg-yellow-500/15 border border-yellow-400/60 text-yellow-100 text-xs leading-relaxed">
                  <p className="font-black uppercase tracking-wider text-yellow-300 mb-0.5">
                    Waiting for Takeout ({boardStatus || 'takeoutInProgress'})
                  </p>
                  <p>
                    Pull your darts from the board. If it stays yellow with an empty board, click <strong>Reset Pi Board</strong> below.
                  </p>
                </div>
              )}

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

              {/* Quick Interactive Throw Simulator & Remote Pi Reset */}
              <div className="p-4 rounded-2xl bg-cyan-950/20 border border-cyan-500/20">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <p className="text-[10px] font-black uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5" /> Throw Pipeline Test Bench
                  </p>
                  <button
                    type="button"
                    onClick={handleResetPiBoard}
                    disabled={resetState === 'sending'}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-black uppercase tracking-wide transition-all active:scale-95 cursor-pointer disabled:opacity-60 ${
                      resetState === 'ok'
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                        : resetState === 'error'
                          ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                          : 'bg-rose-600/25 border-rose-400/60 text-rose-100 hover:bg-rose-600/40'
                    }`}
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${resetState === 'sending' ? 'animate-spin' : ''}`} />
                    {resetState === 'sending' ? 'Resetting…' : 'Reset Pi Board'}
                  </button>
                </div>
                {resetStatusText && (
                  <p
                    className={`mb-2.5 text-[11px] font-mono ${
                      resetState === 'ok'
                        ? 'text-emerald-300'
                        : resetState === 'error'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                    }`}
                  >
                    {resetStatusText}
                  </p>
                )}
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

              {/* Always-On Systemd Boot Service */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                    Always-On Auto-Start on Pi Boot (systemd)
                  </span>
                  <button
                    onClick={copySetup}
                    className="text-[10px] font-bold text-cyan-400 hover:underline uppercase"
                  >
                    {copiedSetup ? '✓ Copied!' : 'Copy Setup'}
                  </button>
                </div>
                <pre className="bg-black/90 p-3 rounded-xl border border-white/10 text-[11px] font-mono text-slate-300 max-h-28 overflow-y-auto leading-relaxed">
                  {systemdSetup}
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
