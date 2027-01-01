import { useEffect, useRef, useState } from "react";
export interface SavedTimer {
  kind: "countdown" | "stopwatch";
  presetMin: number;
  totalSec: number;
  running: boolean;
  finished: boolean;
  endAtMs: number | null;
  remainingMs: number;
  startedAtMs: number | null;
  accumulatedMs: number;
  laps: number[];
}

// Standalone timer simulation ("mô phỏng bấm giờ") for doing a test on
// paper: countdown with presets / custom minutes, or a stopwatch with laps.
// Time is computed from wall-clock timestamps, so it stays accurate even
// while the user switches to another tab of the app (the component stays
// mounted, just hidden).

type Kind = "countdown" | "stopwatch";

const PRESETS = [5, 10, 15, 20, 30, 45, 60, 90];

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const mm = String(m).padStart(2, "0");
  const sss = String(ss).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${sss}` : `${mm}:${sss}`;
}

function beepAndVibrate() {
  try {
    navigator.vibrate?.([250, 120, 250, 120, 500]);
  } catch {
    // vibration unsupported — ignore
  }
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.4, 0.8].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      const t = ctx.currentTime + offset;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.25, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.32);
    });
  } catch {
    // audio blocked — the on-screen "Hết giờ" state still shows
  }
}

export function TimerMode({
  savedTimer,
  savedLoaded,
  onSaveTimer,
}: {
  savedTimer: SavedTimer | null;
  savedLoaded: boolean;
  onSaveTimer: (state: SavedTimer) => void;
}) {
  const [kind, setKind] = useState<Kind>("countdown");
  const [presetMin, setPresetMin] = useState(45);
  const [customMin, setCustomMin] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [displaySec, setDisplaySec] = useState(45 * 60);
  const [totalSec, setTotalSec] = useState(45 * 60);
  const [laps, setLaps] = useState<number[]>([]);

  // Wall-clock anchors. Countdown: endAt (running) / remainingMs (paused).
  // Stopwatch: startedAt (running) / accumulatedMs (paused).
  const endAtRef = useRef(0);
  const remainingMsRef = useRef(45 * 60 * 1000);
  const startedAtRef = useRef(0);
  const accumulatedMsRef = useRef(0);
  const finishedRef = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  const onSaveTimerRef = useRef(onSaveTimer);
  onSaveTimerRef.current = onSaveTimer;

  // Restore the timer after leaving/reopening: countdown keeps its real
  // deadline, stopwatch keeps counting from its start anchor.
  useEffect(() => {
    if (hydrated || !savedLoaded) return;
    if (savedTimer) {
      const now = Date.now();
      setKind(savedTimer.kind);
      setPresetMin(savedTimer.presetMin);
      setTotalSec(savedTimer.totalSec);
      setLaps(savedTimer.laps);
      remainingMsRef.current = savedTimer.remainingMs;
      accumulatedMsRef.current = savedTimer.accumulatedMs;
      endAtRef.current = savedTimer.endAtMs ?? 0;
      startedAtRef.current = savedTimer.startedAtMs ?? 0;
      if (savedTimer.kind === "countdown") {
        if (savedTimer.finished) {
          setFinished(true);
          finishedRef.current = true;
          setRunning(false);
          setDisplaySec(0);
        } else if (savedTimer.running && savedTimer.endAtMs !== null) {
          const remaining = savedTimer.endAtMs - now;
          if (remaining <= 0) {
            setFinished(true);
            finishedRef.current = true;
            setRunning(false);
            setDisplaySec(0);
          } else {
            setRunning(true);
            setDisplaySec(Math.ceil(remaining / 1000));
          }
        } else {
          setRunning(false);
          setDisplaySec(Math.ceil(savedTimer.remainingMs / 1000));
        }
      } else {
        setFinished(false);
        finishedRef.current = false;
        setRunning(savedTimer.running);
        const elapsedMs =
          savedTimer.accumulatedMs +
          (savedTimer.running && savedTimer.startedAtMs !== null
            ? now - savedTimer.startedAtMs
            : 0);
        setDisplaySec(Math.floor(elapsedMs / 1000));
      }
    }
    setHydrated(true);
  }, [hydrated, savedLoaded, savedTimer]);

  // Persist anchors whenever the timer state changes.
  useEffect(() => {
    if (!hydrated) return;
    onSaveTimerRef.current({
      kind,
      presetMin,
      totalSec,
      running,
      finished,
      endAtMs: kind === "countdown" && running ? endAtRef.current : null,
      remainingMs: Math.max(0, Math.floor(remainingMsRef.current)),
      startedAtMs:
        kind === "stopwatch" && running ? startedAtRef.current : null,
      accumulatedMs: Math.max(0, Math.floor(accumulatedMsRef.current)),
      laps,
    });
  }, [hydrated, kind, presetMin, totalSec, running, finished, laps]);

  const started =
    kind === "countdown"
      ? displaySec < totalSec || finished
      : displaySec > 0 || laps.length > 0;

  function resetTo(nextKind: Kind, minutes: number) {
    setRunning(false);
    setFinished(false);
    finishedRef.current = false;
    setLaps([]);
    if (nextKind === "countdown") {
      setTotalSec(minutes * 60);
      setDisplaySec(minutes * 60);
      remainingMsRef.current = minutes * 60 * 1000;
    } else {
      setDisplaySec(0);
      accumulatedMsRef.current = 0;
    }
  }

  function switchKind(next: Kind) {
    if (next === kind) return;
    setKind(next);
    resetTo(next, presetMin);
  }

  function pickPreset(minutes: number) {
    setPresetMin(minutes);
    setCustomError(null);
    resetTo("countdown", minutes);
  }

  function applyCustom() {
    const minutes = Number.parseInt(customMin, 10);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) {
      setCustomError("Nhập số phút từ 1 đến 600.");
      return;
    }
    setCustomError(null);
    setCustomMin("");
    setPresetMin(minutes);
    resetTo("countdown", minutes);
  }

  function start() {
    if (finished) resetTo(kind, presetMin);
    finishedRef.current = false;
    setFinished(false);
    if (kind === "countdown") {
      const remaining = finished
        ? presetMin * 60 * 1000
        : remainingMsRef.current;
      endAtRef.current = Date.now() + remaining;
    } else {
      startedAtRef.current = Date.now();
    }
    setRunning(true);
  }

  function pause() {
    if (kind === "countdown") {
      remainingMsRef.current = Math.max(0, endAtRef.current - Date.now());
    } else {
      accumulatedMsRef.current += Date.now() - startedAtRef.current;
    }
    setRunning(false);
  }

  function adjustMinutes(delta: number) {
    const deltaMs = delta * 60 * 1000;
    if (running) endAtRef.current += deltaMs;
    else remainingMsRef.current = Math.max(1000, remainingMsRef.current + deltaMs);
    setTotalSec((t) => Math.max(60, t + delta * 60));
    setDisplaySec((d) => Math.max(1, d + delta * 60));
    setFinished(false);
    finishedRef.current = false;
  }

  function addLap() {
    setLaps((prev) => [...prev, displaySec]);
  }

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      if (kind === "countdown") {
        const remainingMs = endAtRef.current - Date.now();
        if (remainingMs <= 0) {
          setDisplaySec(0);
          setRunning(false);
          if (!finishedRef.current) {
            finishedRef.current = true;
            setFinished(true);
            beepAndVibrate();
          }
          return;
        }
        setDisplaySec(Math.ceil(remainingMs / 1000));
      } else {
        const elapsedMs =
          accumulatedMsRef.current + (Date.now() - startedAtRef.current);
        setDisplaySec(Math.floor(elapsedMs / 1000));
      }
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [running, kind]);

  const remainingFrac =
    kind === "countdown" && totalSec > 0 ? displaySec / totalSec : 0;
  const urgent = kind === "countdown" && !finished && displaySec <= 60 && started;
  const warning =
    kind === "countdown" && !finished && displaySec <= 300 && displaySec > 60 && started;

  return (
    <section
      aria-label="Mô phỏng bấm giờ làm bài kiểm tra"
      className="mx-auto mt-5 w-full max-w-2xl px-4 pb-10"
    >
      <p className="text-sm leading-relaxed text-[var(--dim)]">
        Bấm giờ như phòng thi khi làm bài kiểm tra trên giấy: chọn thời gian,
        bấm bắt đầu, hết giờ đồng hồ kêu và rung (nếu điện thoại hỗ trợ).
        Chuyển sang phần học khác đồng hồ vẫn chạy; thoát app vào lại đồng
        hồ vẫn đúng mốc.
      </p>

      <div
        className="mt-4 grid grid-cols-2 gap-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-1"
        role="group"
        aria-label="Loại đồng hồ"
      >
        <button
          type="button"
          aria-pressed={kind === "countdown"}
          onClick={() => switchKind("countdown")}
          className={`rounded-[calc(var(--radius)-4px)] px-3 py-2 font-display text-[15px] font-semibold ${
            kind === "countdown"
              ? "bg-[var(--accent)] text-[var(--on-accent)]"
              : "text-[var(--dim)]"
          }`}
        >
          Đếm ngược
        </button>
        <button
          type="button"
          aria-pressed={kind === "stopwatch"}
          onClick={() => switchKind("stopwatch")}
          className={`rounded-[calc(var(--radius)-4px)] px-3 py-2 font-display text-[15px] font-semibold ${
            kind === "stopwatch"
              ? "bg-[var(--accent)] text-[var(--on-accent)]"
              : "text-[var(--dim)]"
          }`}
        >
          Bấm giờ lên
        </button>
      </div>

      {kind === "countdown" && (
        <>
          <h2 className="mt-5 font-display text-base font-bold text-[var(--text)]">
            Thời gian làm bài
          </h2>
          <div
            className="mt-2 flex flex-wrap gap-1.5"
            role="group"
            aria-label="Chọn nhanh thời gian"
          >
            {PRESETS.map((min) => (
              <button
                key={min}
                type="button"
                aria-pressed={presetMin === min && !started}
                onClick={() => pickPreset(min)}
                className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
                  presetMin === min
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                }`}
              >
                {min} phút
              </button>
            ))}
          </div>
          <div className="mt-3 flex items-start gap-2">
            <div className="flex-1">
              <label htmlFor="custom-minutes" className="sr-only">
                Số phút tự chọn
              </label>
              <input
                id="custom-minutes"
                type="number"
                inputMode="numeric"
                min={1}
                max={600}
                value={customMin}
                onChange={(e) => setCustomMin(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") applyCustom();
                }}
                placeholder="Số phút tự chọn, vd 25"
                className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
              />
              {customError && (
                <p role="alert" className="mt-1 text-sm text-[var(--accent)]">
                  {customError}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={applyCustom}
              className="rounded-[var(--radius)] border border-[var(--accent)] px-4 py-2 font-display font-semibold text-[var(--accent)]"
            >
              Đặt giờ
            </button>
          </div>
        </>
      )}

      <div
        className={`mt-5 rounded-[var(--radius)] border px-5 py-6 text-center shadow-[0_2px_14px_rgba(28,25,23,0.08)] ${
          finished
            ? "border-[var(--accent)] bg-[var(--accent-soft)]"
            : "border-[var(--border)] bg-[var(--surface)]"
        }`}
      >
        <p className="text-sm font-medium text-[var(--dim)]">
          {finished
            ? "Hết giờ!"
            : kind === "countdown"
              ? running
                ? "Thời gian còn lại"
                : started
                  ? "Đang tạm dừng"
                  : `Sẵn sàng · ${presetMin} phút`
              : running
                ? "Đang bấm giờ"
                : started
                  ? "Đang tạm dừng"
                  : "Sẵn sàng bấm giờ"}
        </p>
        <p
          role="timer"
          aria-label={
            kind === "countdown"
              ? `Còn ${formatClock(displaySec)}`
              : `Đã ${formatClock(displaySec)}`
          }
          className={`mt-1 font-display text-6xl font-extrabold tabular-nums leading-none ${
            finished || urgent
              ? "text-[var(--accent)]"
              : warning
                ? "text-[var(--gold)]"
                : "text-[var(--text)]"
          } ${urgent && running ? "animate-pulse" : ""}`}
        >
          {formatClock(displaySec)}
        </p>
        {kind === "countdown" && (
          <div
            className="mx-auto mt-4 h-2.5 w-full max-w-sm overflow-hidden rounded-full bg-[var(--surface-alt)]"
            role="progressbar"
            aria-valuenow={displaySec}
            aria-valuemin={0}
            aria-valuemax={totalSec}
            aria-label="Thời gian còn lại"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${
                finished || urgent
                  ? "bg-[var(--accent)]"
                  : warning
                    ? "bg-[var(--gold)]"
                    : "bg-[var(--green)]"
              }`}
              style={{ width: `${Math.min(100, remainingFrac * 100)}%` }}
            />
          </div>
        )}
        {urgent && !finished && (
          <p role="status" className="mt-3 font-display font-bold text-[var(--accent)]">
            Còn dưới 1 phút!
          </p>
        )}
        {warning && (
          <p role="status" className="mt-3 font-display font-semibold text-[var(--gold)]">
            Còn dưới 5 phút, kiểm tra lại bài đi.
          </p>
        )}
        {finished && (
          <p role="status" className="mt-3 font-display font-bold text-[var(--accent)]">
            Hết giờ làm bài — nộp bài thôi!
          </p>
        )}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        {running ? (
          <button
            type="button"
            onClick={pause}
            className="rounded-[var(--radius)] bg-[var(--gold)] px-4 py-3.5 font-display text-lg font-bold text-white"
          >
            Tạm dừng
          </button>
        ) : (
          <button
            type="button"
            onClick={start}
            className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-3.5 font-display text-lg font-bold text-[var(--on-accent)]"
          >
            {finished
              ? "Bấm giờ lại"
              : started
                ? "Tiếp tục"
                : "Bắt đầu"}
          </button>
        )}
        <button
          type="button"
          onClick={() => resetTo(kind, presetMin)}
          className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 font-display text-lg font-semibold text-[var(--text)]"
        >
          Đặt lại
        </button>
      </div>

      {kind === "countdown" ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={displaySec <= 60 || finished}
            onClick={() => adjustMinutes(-1)}
            className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)] disabled:opacity-40"
          >
            −1 phút
          </button>
          <button
            type="button"
            disabled={finished}
            onClick={() => adjustMinutes(1)}
            className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)] disabled:opacity-40"
          >
            +1 phút
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={!running}
          onClick={addLap}
          className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)] disabled:opacity-40"
        >
          Đánh dấu mốc (xong một phần bài)
        </button>
      )}

      {kind === "stopwatch" && laps.length > 0 && (
        <>
          <h2 className="mt-6 font-display text-base font-bold text-[var(--text)]">
            Các mốc đã đánh dấu
          </h2>
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4">
            {laps.map((lap, i) => {
              const prev = i > 0 ? (laps[i - 1] ?? 0) : 0;
              return (
                <li
                  key={i}
                  className="flex items-baseline justify-between gap-3 py-2.5 text-sm"
                >
                  <span className="text-[var(--dim)]">Mốc {i + 1}</span>
                  <span className="font-display font-semibold tabular-nums text-[var(--text)]">
                    {formatClock(lap)}
                    <span className="ml-2 font-normal text-[var(--dim)]">
                      (+{formatClock(lap - prev)})
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
