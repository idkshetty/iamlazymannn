"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  PARTICIPANTS,
  computeTargetRotation,
  findParticipantIndex,
  getRestRotationForIndex,
  toFirebaseGiverKey,
} from "@/lib/wheel-data";
import {
  clearSpinLock,
  fetchPublicIp,
  readSpinLock,
  writeSpinLock,
  type SpinLockRecord,
} from "@/lib/ip-lock";
import { claimWheelSpin, subscribeWheelState } from "@/lib/firebase-wheel";

const TWO_PI = Math.PI * 2;
const SLICE_COUNT = PARTICIPANTS.length;
const SLICE_ANGLE = TWO_PI / SLICE_COUNT;
const SPIN_DURATION_MS = 5200;

function getSliceUnderPointer(rotation: number): number {
  const normalized = ((-rotation % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.floor(normalized / SLICE_ANGLE) % SLICE_COUNT;
}

function drawWheel(canvas: HTMLCanvasElement, rotation: number): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const cssSize = canvas.clientWidth || 420;
  const targetSize = Math.round(cssSize * dpr);
  if (canvas.width !== targetSize || canvas.height !== targetSize) {
    canvas.width = targetSize;
    canvas.height = targetSize;
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssSize, cssSize);

  const cx = cssSize / 2;
  const cy = cssSize / 2;
  const radius = cssSize / 2 - 8;

  ctx.beginPath();
  ctx.arc(cx, cy, radius + 3, 0, TWO_PI);
  ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
  ctx.fill();

  for (let i = 0; i < SLICE_COUNT; i++) {
    const startAngle = rotation - Math.PI / 2 + i * SLICE_ANGLE;
    const endAngle = startAngle + SLICE_ANGLE;
    const midAngle = startAngle + SLICE_ANGLE / 2;
    const person = PARTICIPANTS[i];

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = person.color;
    ctx.fill();

    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(midAngle);
    const fontSize = Math.max(11, Math.min(16, Math.round(radius * 0.075)));
    ctx.font = `900 ${fontSize}px "Comic Sans MS", "Trebuchet MS", sans-serif`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 3;
    ctx.shadowOffsetX = 1;
    ctx.shadowOffsetY = 1;
    ctx.fillText(person.name, radius - 14, 0, radius * 0.62);
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, TWO_PI);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  const hubRadius = Math.max(22, radius * 0.145);
  ctx.beginPath();
  ctx.arc(cx, cy, hubRadius, 0, TWO_PI);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#d42c2c";
  ctx.stroke();

  const iconSize = Math.round(hubRadius * 1.15);
  ctx.font = `${iconSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("🎁", cx, cy + 1);

  ctx.restore();
}

export default function WheelView() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rotationRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);
  const tickTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const spinningRef = useRef(false);
  const lockRecordRef = useRef<SpinLockRecord | null>(null);

  const [nameInput, setNameInput] = useState("");
  const [error, setError] = useState("");
  const [firebaseError, setFirebaseError] = useState("");
  const [checkingLock, setCheckingLock] = useState(true);
  const [detectedIp, setDetectedIp] = useState<string | null>(null);
  const [lockRecord, setLockRecord] = useState<SpinLockRecord | null>(null);
  const [ipLockedExternally, setIpLockedExternally] = useState(false);
  const [spinCount, setSpinCount] = useState<number | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [justRevealed, setJustRevealed] = useState(false);
  const [hideRecipient, setHideRecipient] = useState(false);
  const [pointerTick, setPointerTick] = useState(false);

  const playTick = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") void ctx.resume();

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(780, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(240, ctx.currentTime + 0.035);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.045);
    } catch {
      // Audio is optional.
    }
  }, []);

  const playWinChime = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") void ctx.resume();

      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const start = ctx.currentTime + idx * 0.085;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.3);
      });
    } catch {
      // Audio is optional.
    }
  }, []);

  const redraw = useCallback(() => {
    if (canvasRef.current) {
      drawWheel(canvasRef.current, rotationRef.current);
    }
  }, []);

  // Load IP, local lock, and subscribe to live Firebase RTDB state
  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};

    async function init() {
      const ip = await fetchPublicIp();
      if (!active) return;
      setDetectedIp(ip);

      const localExisting = await readSpinLock(ip);
      if (!active) return;
      if (localExisting) {
        lockRecordRef.current = localExisting;
        setLockRecord(localExisting);
        rotationRef.current = getRestRotationForIndex(localExisting.recipientIndex);
        redraw();
      }
      setCheckingLock(false);

      unsubscribe = subscribeWheelState(
        ({ spinCount: liveCount, isIpLocked, spunGivers, hasGiversSnapshot }) => {
          if (!active) return;
          setSpinCount(liveCount);
          setFirebaseError("");

          // Never interrupt an active spin animation when our own claim commits
          if (!spinningRef.current) {
            setIpLockedExternally(isIpLocked);

            // If this device holds a stale local lock from an earlier round (giver not in live spunGivers), auto-unlock it
            if (hasGiversSnapshot && lockRecordRef.current) {
              const giverKey = toFirebaseGiverKey(lockRecordRef.current.giver);
              if (spunGivers[giverKey] !== true) {
                void clearSpinLock();
                lockRecordRef.current = null;
                setLockRecord(null);
                setJustRevealed(false);
                rotationRef.current = 0;
                redraw();
              }
            }
          }
        },
        ip,
        (message) => {
          if (active) setFirebaseError(message);
        },
      );
    }

    void init();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [redraw]);

  // Draw on mount and resize
  useEffect(() => {
    redraw();
    const onResize = () => redraw();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      if (animFrameRef.current !== null) {
        window.cancelAnimationFrame(animFrameRef.current);
      }
      if (tickTimerRef.current !== null) {
        window.clearTimeout(tickTimerRef.current);
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [redraw]);

  async function handleSpin(event: FormEvent) {
    event.preventDefault();
    if (checkingLock || claiming || spinning || lockRecord) return;

    setError("");
    const giverIndex = findParticipantIndex(nameInput);
    if (giverIndex === -1) {
      setError("That name isn't on the wheel. Check the spelling and try again!");
      return;
    }

    const localExisting = await readSpinLock(detectedIp);
    if (localExisting) {
      lockRecordRef.current = localExisting;
      setLockRecord(localExisting);
      rotationRef.current = getRestRotationForIndex(localExisting.recipientIndex);
      redraw();
      return;
    }

    setClaiming(true);
    spinningRef.current = true;

    const claim = await claimWheelSpin(giverIndex, detectedIp);
    setClaiming(false);

    if (claim.status !== "claimed") {
      spinningRef.current = false;
      if ("spinCount" in claim) {
        setSpinCount(claim.spinCount);
      }
      if (claim.status === "ip_locked") {
        setIpLockedExternally(true);
      } else if (claim.status === "giver_already_spun") {
        setError(
          `${claim.giver} has already spun the wheel! Each person can only spin once.`,
        );
      } else if (claim.status === "all_taken") {
        setError(`All ${SLICE_COUNT} classmates have already spun the wheel!`);
      } else {
        setError(claim.message);
      }
      return;
    }

    setSpinCount(claim.spinCount);
    lockRecordRef.current = claim.record;
    await writeSpinLock(claim.record);

    const startRotation = rotationRef.current;
    const extraTurns = 6 + Math.floor(Math.random() * 3);
    const jitter = (Math.random() * 2 - 1) * 0.28;
    const targetRotation = computeTargetRotation(
      startRotation,
      claim.record.recipientIndex,
      extraTurns,
      jitter,
    );

    setSpinning(true);
    setJustRevealed(false);
    let lastSlice = getSliceUnderPointer(startRotation);
    const startTime = performance.now();

    const animate = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / SPIN_DURATION_MS);
      const eased = 1 - Math.pow(1 - t, 4);
      const current = startRotation + (targetRotation - startRotation) * eased;
      rotationRef.current = current;
      redraw();

      const currentSlice = getSliceUnderPointer(current);
      if (currentSlice !== lastSlice) {
        lastSlice = currentSlice;
        playTick();
        setPointerTick(true);
        if (tickTimerRef.current !== null) window.clearTimeout(tickTimerRef.current);
        tickTimerRef.current = window.setTimeout(() => setPointerTick(false), 75);
      }

      if (t < 1) {
        animFrameRef.current = window.requestAnimationFrame(animate);
      } else {
        animFrameRef.current = null;
        spinningRef.current = false;
        rotationRef.current = targetRotation;
        redraw();
        setSpinning(false);
        setJustRevealed(true);
        setLockRecord(claim.record);
        playWinChime();
      }
    };

    animFrameRef.current = window.requestAnimationFrame(animate);
  }

  const remainingCount =
    spinCount !== null ? Math.max(0, SLICE_COUNT - spinCount) : null;
  const progressPct =
    spinCount !== null ? Math.min(100, Math.round((spinCount / SLICE_COUNT) * 100)) : 0;

  return (
    <main id="main" className="wheel-page wrapper">
      <section className="wheel-stage">
        <div className="wheel-header">
          <span className="wheel-eyebrow">🎄 SECRET SANTA WHEEL 🎄</span>
          <h1>Spin to get your person!</h1>
          <p className="wheel-sub">
            Type your exact name from the wheel below. Everyone stays on the wheel,
            already-taken names are skipped live across all devices, and you only get{" "}
            <strong>one spin</strong>.
          </p>

          <div className="wheel-counter" aria-live="polite">
            <div className="wheel-counter-row">
              <strong>
                🎡 {spinCount !== null ? spinCount : "…"} / {SLICE_COUNT} have spun
              </strong>
              <span>
                {remainingCount === null
                  ? "Syncing live count…"
                  : remainingCount === 0
                    ? "🎉 Everyone has spun!"
                    : `${remainingCount} left`}
              </span>
            </div>
            <div className="wheel-progress-track" aria-hidden="true">
              <div
                className="wheel-progress-fill"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="wheel-layout">
          <div className="wheel-column">
            <div className="wheel-container" aria-label="Secret Santa name wheel">
              <div
                className={`wheel-pointer${pointerTick ? " tick" : ""}`}
                aria-hidden="true"
              />
              <canvas ref={canvasRef} className="wheel-canvas" />
            </div>
          </div>

          <div className="wheel-panel">
            {firebaseError && (
              <p className="wheel-error" role="alert">
                {firebaseError}
              </p>
            )}

            {checkingLock ? (
              <div className="wheel-locked-card">
                <p className="wheel-ip-badge">🔒 Checking IP &amp; spin lock…</p>
                <p>Hang tight while we check if this device or IP already spun.</p>
              </div>
            ) : lockRecord && !spinning ? (
              <div className="wheel-locked-card">
                {justRevealed ? (
                  <div className="wheel-result-card" role="status" aria-live="polite">
                    <span className="wheel-eyebrow">🎉 MATCH LOCKED IN!</span>
                    <p className="wheel-result-intro">
                      Hey <strong>{lockRecord.giver}</strong>! You are Secret Santa for:
                    </p>
                    <h2 className="wheel-recipient-name">
                      {hideRecipient ? "🤫 Hidden" : lockRecord.recipient}
                    </h2>
                  </div>
                ) : (
                  <div className="wheel-result-card" role="status" aria-live="polite">
                    <span className="wheel-eyebrow">🎁 YOUR SAVED MATCH</span>
                    <p className="wheel-result-intro">
                      Hey <strong>{lockRecord.giver}</strong>, you already spun! You got:
                    </p>
                    <h2 className="wheel-recipient-name">
                      {hideRecipient ? "🤫 Hidden" : lockRecord.recipient}
                    </h2>
                  </div>
                )}

                <div className="wheel-lock-meta">
                  <p className="wheel-ip-badge">
                    🔒 IP LOCKED — 1 SPIN ONLY
                    {lockRecord.ip || detectedIp
                      ? ` (${lockRecord.ip || detectedIp})`
                      : ""}
                  </p>
                  <p className="wheel-lock-note">
                    You already spun the wheel and cannot spin again. Keep your person a
                    secret!
                  </p>
                  <button
                    type="button"
                    className="button light"
                    onClick={() => setHideRecipient((prev) => !prev)}
                  >
                    {hideRecipient ? "👀 Show my person" : "🙈 Hide name"}
                  </button>
                </div>
              </div>
            ) : ipLockedExternally && !spinning ? (
              <div className="wheel-locked-card">
                <p className="wheel-ip-badge">
                  🔒 IP LOCKED — 1 SPIN ONLY{detectedIp ? ` (${detectedIp})` : ""}
                </p>
                <p className="wheel-lock-note">
                  This IP has already spun the wheel and cannot spin again. Open the
                  site on the same browser you originally spun on to see your saved
                  match.
                </p>
              </div>
            ) : (
              <form className="wheel-form" onSubmit={handleSpin}>
                <p className="wheel-ip-badge">
                  {detectedIp
                    ? `🛡️ Global IP Lock Active (${detectedIp})`
                    : "🛡️ Device Spin Lock Active"}
                </p>
                <label htmlFor="spinner-name">Type your name</label>
                <input
                  id="spinner-name"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="words"
                  spellCheck={false}
                  maxLength={40}
                  value={nameInput}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    if (error) setError("");
                  }}
                  placeholder="e.g. Vishnu"
                  disabled={spinning || claiming}
                  required
                />
                <p className="wheel-hint">
                  Names on wheel: {PARTICIPANTS.map((p) => p.name).join(", ")}.
                </p>
                {error && (
                  <p className="wheel-error" role="alert">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  className="button coral full wheel-spin-btn"
                  disabled={spinning || claiming || checkingLock}
                >
                  {claiming
                    ? "🔒 Locking your spin…"
                    : spinning
                      ? "🎡 Spinning the wheel…"
                      : "🎡 SPIN THE WHEEL!"}
                </button>
              </form>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
