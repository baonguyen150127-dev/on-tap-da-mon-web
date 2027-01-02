import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { QuestionText } from "./QuestionText";
import { ExplanationBox } from "./ExplanationBox";
import { FeedbackBanner, ScoreTally } from "./AnswerUI";

type DeckData = ApiResponse<typeof api, "getDeck">;
export type ExamCard = DeckData["cards"][number] & {
  facultyNumber?: number;
  exam40Number?: number;
  deche40Number?: number;
  confidence?: "sure" | "uncertain";
  uncertainReason?: string;
  answerSource?: string;
};
type SavedExam = ApiResponse<typeof api, "getSavedState">["exam"];
export type Slot = "deck" | "faculty87" | "exam40" | "deche40";

export function slotOfCard(card: ExamCard): Slot {
  if (card.deche40Number !== undefined) return "deche40";
  if (card.exam40Number !== undefined) return "exam40";
  if (card.facultyNumber !== undefined) return "faculty87";
  return "deck";
}

interface ExamOption {
  letter: string; // letter shown in this exam (options are shuffled)
  text: string;
  origLetter: string; // letter in the original card
}

interface ExamQuestion {
  card: ExamCard;
  options: ExamOption[];
  correctOrig: string;
}

type Phase = "setup" | "taking" | "result";

const DECK_COUNT_CHOICES = [40];
const FACULTY_COUNT_CHOICES = [40, 87];
// Time-limit choices: -1 = 1 minute per question, 0 = no limit,
// otherwise a fixed number of minutes. Hết giờ bài tự nộp.
const TIME_CHOICES = [50, -1, 0, 30, 60];
const LETTERS = ["A", "B", "C", "D", "E", "F"];

function shuffledCopy<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const ai = a[i];
    const aj = a[j];
    if (ai !== undefined && aj !== undefined) {
      a[i] = aj;
      a[j] = ai;
    }
  }
  return a;
}

function buildQuestions(
  cards: ExamCard[],
  shuffle = true,
): ExamQuestion[] {
  return (shuffle ? shuffledCopy(cards) : [...cards]).map((card) => ({
    card,
    correctOrig: card.correct[0] ?? "",
    options: (shuffle ? shuffledCopy(card.options) : [...card.options]).map(
      (opt, i) => ({
      letter: LETTERS[i] ?? String(i + 1),
      text: opt.text,
        origLetter: opt.letter,
      }),
    ),
  }));
}

function formatCountdown(sec: number): string {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${h > 0 ? `${h}:` : ""}${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

export function ExamMode({
  cards,
  facultyCards,
  exam40Cards,
  deche40Cards,
  isLoading,
  savedExam,
  onExamStateChange,
  onTakingChange,
  onRecordAnswers,
  onGoReview,
  initialSlot = "deck",
  initialChapter = 0,
}: {
  cards: ExamCard[];
  facultyCards: ExamCard[];
  exam40Cards: ExamCard[];
  deche40Cards: ExamCard[];
  isLoading: boolean;
  savedExam: SavedExam;
  onExamStateChange: (state: SavedExam) => void;
  onTakingChange: (taking: boolean) => void;
  onRecordAnswers: (
    items: {
      cardId: string;
      slot: Slot;
      picked: string | null;
      correct: boolean;
    }[],
  ) => void;
  onGoReview: (group: "wrong" | "correct") => void;
  initialSlot?: Slot;
  initialChapter?: number;
}) {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<Phase>("setup");
  const [draftPhase, setDraftPhase] = useState<"taking" | "result">("taking");
  const [slot, setSlot] = useState<Slot>(initialSlot); // setup selection
  const [paperSlot, setPaperSlot] = useState<Slot>("deck"); // slot of the saved/current paper
  const [chapter, setChapter] = useState(initialChapter); // 0 = tất cả
  const [count, setCount] = useState(40);
  const [timeChoice, setTimeChoice] = useState(50); // như UTEx: 40 câu / 50 phút
  const [onlyWeak, setOnlyWeak] = useState(false);
  // Chấm ngay: chọn là báo đúng/sai + đếm số câu đúng/sai ngay.
  // Thi thật: nộp bài mới chấm.
  const [instantChoice, setInstantChoice] = useState(false);
  const [instant, setInstant] = useState(false);
  const [flagged, setFlagged] = useState<boolean[]>([]);
  const [showTimer, setShowTimer] = useState(true);
  const [showSummary, setShowSummary] = useState(false);

  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [answers, setAnswers] = useState<(string | null)[]>([]);
  const [index, setIndex] = useState(0);
  const [scopeLabel, setScopeLabel] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [limitSec, setLimitSec] = useState<number | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [finalDuration, setFinalDuration] = useState(0);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [marked, setMarked] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const startedAt = useRef(0);
  const elapsedRef = useRef(0);
  const recordedRef = useRef(false);
  const statsRecordedRef = useRef(false);
  const hydratedRef = useRef(false);

  const attemptsQuery = useQuery({
    queryKey: ["examAttempts"],
    queryFn: () => api.listExamAttempts({}),
    enabled: phase === "setup",
  });

  const recordMutation = useMutation({
    mutationFn: (args: {
      scopeLabel: string;
      total: number;
      correct: number;
      durationSec: number;
    }) => api.recordExamAttempt(args),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["examAttempts"] }),
  });

  const markMutation = useMutation({
    mutationFn: (items: { cardId: string; status: "known" | "unknown" }[]) =>
      api.setCardStatuses({ items }),
    onSuccess: () => {
      setMarked(true);
      queryClient.invalidateQueries({ queryKey: ["deck"] });
    },
  });

  const saveMutation = useMutation({
    mutationFn: (state: SavedExam) => api.saveExamState({ state }),
    onSuccess: () => setSaveError(false),
    onError: () => setSaveError(true),
  });
  const saveMutateRef = useRef(saveMutation.mutate);
  saveMutateRef.current = saveMutation.mutate;

  // Exam pools: only cards with options and a single correct answer
  // (fill-in / matching cards stay in the by-chapter study mode).
  // The 87 faculty questions are a separate slot, never mixed into the deck.
  const eligibleDeck = useMemo(
    () => cards.filter((c) => c.options.length > 0 && c.correct.length === 1),
    [cards],
  );
  const eligibleFaculty = useMemo(
    () =>
      facultyCards.filter(
        (c) => c.options.length > 0 && c.correct.length === 1,
      ),
    [facultyCards],
  );
  const eligibleExam40 = useMemo(
    () =>
      exam40Cards.filter(
        (c) => c.options.length > 0 && c.correct.length === 1,
      ),
    [exam40Cards],
  );
  const eligibleDeche40 = useMemo(
    () =>
      deche40Cards.filter(
        (c) => c.options.length > 0 && c.correct.length === 1,
      ),
    [deche40Cards],
  );
  const slotCards =
    slot === "faculty87"
      ? eligibleFaculty
      : slot === "exam40"
        ? eligibleExam40
        : slot === "deche40"
          ? eligibleDeche40
          : eligibleDeck;
  const chapterCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const c of slotCards) counts[c.chapter] = (counts[c.chapter] ?? 0) + 1;
    return counts;
  }, [slotCards]);
  const pool = useMemo(
    () =>
      slotCards.filter((c) => {
        if (chapter !== 0 && c.chapter !== chapter) return false;
        if (slot === "deck" && onlyWeak && c.status === "known") return false;
        return true;
      }),
    [slotCards, chapter, onlyWeak, slot],
  );
  const examSize = Math.min(count, pool.length);
  const countChoices =
    slot === "faculty87" ? FACULTY_COUNT_CHOICES : DECK_COUNT_CHOICES;

  const answeredCount = answers.filter((a) => a !== null).length;
  const results = useMemo(
    () =>
      questions.map((q, i) => ({
        question: q,
        picked: answers[i] ?? null,
        isCorrect: answers[i] === q.correctOrig,
      })),
    [questions, answers],
  );
  const correctCount = results.filter((r) => r.isCorrect).length;
  const wrongAnsweredCount = answeredCount - correctCount;
  const blankCount = questions.length - answeredCount;
  const wrongResults = results.filter((r) => !r.isCorrect);
  const correctResults = results.filter((r) => r.isCorrect);
  const hasDraft = questions.length > 0 && phase === "setup";

  useEffect(() => {
    onTakingChange(phase === "taking");
  }, [phase, onTakingChange]);

  useEffect(() => {
    elapsedRef.current = elapsed;
  }, [elapsed]);

  // Restore the saved exam once the card data is in: reopening the app (or
  // coming back to this tab) continues the same paper, same answers, same
  // question — the clock resumes from the saved elapsed time (it pauses
  // while the user is away instead of expiring the paper).
  useEffect(() => {
    if (hydratedRef.current || isLoading) return;
    if (cards.length === 0 && facultyCards.length === 0 && exam40Cards.length === 0 && deche40Cards.length === 0) return;
    hydratedRef.current = true;
    if (!savedExam) return;
    const byId = new Map<string, ExamCard>();
    for (const c of [...cards, ...facultyCards, ...exam40Cards, ...deche40Cards]) byId.set(c.id, c);
    const restored: ExamQuestion[] = [];
    for (const ref of savedExam.questions) {
      const card = byId.get(ref.cardId);
      if (!card) return; // data changed under the draft; start clean
      const options: ExamOption[] = [];
      ref.optionOrder.forEach((origLetter, i) => {
        const opt = card.options.find((o) => o.letter === origLetter);
        if (opt) {
          options.push({
            letter: LETTERS[i] ?? String(i + 1),
            text: opt.text,
            origLetter: opt.letter,
          });
        }
      });
      if (options.length !== card.options.length) return;
      restored.push({ card, options, correctOrig: card.correct[0] ?? "" });
    }
    setSlot(savedExam.slot);
    setPaperSlot(savedExam.slot);
    setInstant(savedExam.instant);
    setInstantChoice(savedExam.instant);
    setQuestions(restored);
    setAnswers(
      restored.map((_, i) => savedExam.answers[i] ?? null),
    );
    setFlagged(restored.map((_, i) => savedExam.flagged[i] ?? false));
    setIndex(Math.min(savedExam.index, Math.max(0, restored.length - 1)));
    setScopeLabel(savedExam.scopeLabel);
    setLimitSec(savedExam.limitSec);
    setElapsed(savedExam.elapsedSec);
    elapsedRef.current = savedExam.elapsedSec;
    setTimedOut(savedExam.timedOut);
    setFinalDuration(savedExam.finalDuration);
    setMarked(savedExam.marked);
    recordedRef.current = savedExam.recorded;
    statsRecordedRef.current = savedExam.statsRecorded;
    setDraftPhase(savedExam.phase);
    startedAt.current = Date.now() - savedExam.elapsedSec * 1000;
    setPhase(savedExam.exitedToSetup ? "setup" : savedExam.phase);
  }, [isLoading, cards, facultyCards, exam40Cards, deche40Cards, savedExam]);

  // Persist the paper whenever it changes (answers, position, phase…),
  // debounced; the elapsed clock is captured at save time.
  const buildSavedState = (): SavedExam => {
    if (questions.length === 0) return null;
    return {
      slot: paperSlot,
      phase: phase === "setup" ? draftPhase : phase,
      exitedToSetup: phase === "setup",
      instant,
      scopeLabel,
      limitSec,
      elapsedSec: Math.floor(elapsedRef.current),
      index,
      questions: questions.map((q) => ({
        cardId: q.card.id,
        optionOrder: q.options.map((o) => o.origLetter),
      })),
      answers,
      flagged,
      timedOut,
      finalDuration,
      marked,
      recorded: recordedRef.current,
      statsRecorded: statsRecordedRef.current,
    };
  };
  const buildSavedRef = useRef(buildSavedState);
  buildSavedRef.current = buildSavedState;

  useEffect(() => {
    if (!hydratedRef.current || questions.length === 0) return;
    const id = window.setTimeout(() => {
      const state = buildSavedRef.current();
      if (state) {
        onExamStateChange(state);
        saveMutateRef.current(state);
      }
    }, 350);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    phase,
    draftPhase,
    questions,
    answers,
    flagged,
    index,
    paperSlot,
    instant,
    scopeLabel,
    limitSec,
    timedOut,
    finalDuration,
    marked,
  ]);

  // While taking, also save the clock periodically and when the app is
  // hidden, so leaving mid-question keeps the elapsed time.
  useEffect(() => {
    if (phase !== "taking") return;
    const saveNow = () => {
      const state = buildSavedRef.current();
      if (state) {
        onExamStateChange(state);
        saveMutateRef.current(state);
      }
    };
    const id = window.setInterval(saveNow, 15000);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") saveNow();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Exam timer: counts up, and counts down to auto-submit when a time
  // limit is set. submitRef always points at the freshest submit closure
  // so the auto-submit grades the answers as they stand at 0:00.
  const submitRef = useRef<() => void>(() => {});
  useEffect(() => {
    submitRef.current = () => submit(true);
  });
  useEffect(() => {
    if (phase !== "taking") return;
    const tick = () => {
      const e = Math.floor((Date.now() - startedAt.current) / 1000);
      if (limitSec !== null && e >= limitSec) {
        setElapsed(limitSec);
        elapsedRef.current = limitSec;
        submitRef.current();
        return;
      }
      setElapsed(e);
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [phase, limitSec]);

  // Keyboard: A–D / 1–4 to answer, ←/→ to move.
  useEffect(() => {
    if (phase !== "taking") return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      const q = questions[index];
      if (!q) return;
      if (e.key === "ArrowRight") {
        setIndex((i) => Math.min(i + 1, questions.length - 1));
      } else if (e.key === "ArrowLeft") {
        setIndex((i) => Math.max(i - 1, 0));
      } else {
        const k = e.key.toUpperCase();
        const opt =
          q.options.find((o) => o.letter === k) ??
          q.options[Number.parseInt(k, 10) - 1];
        if (opt) pickAnswer(opt.origLetter);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // pickAnswer is stable enough for this listener's lifetime per index.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, index, questions, instant, answers]);

  function limitMinutesFor(questionCount: number): number | null {
    if (timeChoice === -1) return questionCount; // 1 phút/câu
    if (timeChoice === 0) return null;
    return timeChoice;
  }

  function startExam(
    fromCards: ExamCard[],
    label: string,
    examSlot: Slot,
    useInstant: boolean,
    shuffle = true,
  ) {
    const limitMin = limitMinutesFor(fromCards.length);
    const qs = buildQuestions(fromCards, shuffle);
    setSlot(examSlot);
    setPaperSlot(examSlot);
    setInstant(useInstant);
    setQuestions(qs);
    setAnswers(new Array<string | null>(qs.length).fill(null));
    setFlagged(new Array<boolean>(qs.length).fill(false));
    setShowSummary(false);
    setShowTimer(true);
    setIndex(0);
    setScopeLabel(
      limitMin !== null ? `${label} · giới hạn ${limitMin} phút` : label,
    );
    setLimitSec(limitMin !== null ? limitMin * 60 : null);
    setTimedOut(false);
    setElapsed(0);
    elapsedRef.current = 0;
    setFinalDuration(0);
    setConfirmDiscard(false);
    setMarked(false);
    recordedRef.current = false;
    statsRecordedRef.current = false;
    startedAt.current = Date.now();
    setDraftPhase("taking");
    setPhase("taking");
  }

  function startFromSetup() {
    if (slot === "exam40" || slot === "deche40") {
      // Đề gốc: giữ nguyên thứ tự câu 1–40 và thứ tự đáp án như file đề.
      startExam(
        slot === "exam40" ? eligibleExam40 : eligibleDeche40,
        (slot === "exam40"
          ? "Đề thi UTEx 27/12 · trọn 40 câu gốc"
          : "Đề chế mới 31/12 · trọn 40 câu") +
          (instantChoice ? " · chấm ngay" : " · thi thật"),
        slot,
        instantChoice,
        false,
      );
      return;
    }
    const picked = shuffledCopy(pool).slice(0, examSize);
    const slotLabel =
      slot === "faculty87" ? "87 câu tài liệu khoa" : "Đề xáo từ 524 thẻ";
    const label =
      `${slotLabel} · ` +
      (chapter === 0 ? "Tất cả các chương" : `Chương ${chapter}`) +
      (slot === "deck" && onlyWeak ? " · câu chưa thuộc/chưa học" : "") +
      (instantChoice ? " · chấm ngay" : " · thi thật");
    startExam(picked, label, slot, instantChoice);
  }

  function pickAnswer(origLetter: string) {
    // Chấm ngay locks the question once answered, so the live
    // correct/wrong tally always reflects the first pick.
    if (instant && answers[index] !== null && answers[index] !== undefined) {
      return;
    }
    setAnswers((prev) => {
      const next = [...prev];
      next[index] = origLetter;
      return next;
    });
    // Instant grading records the pick into answer history right away;
    // real-exam mode records everything at submit instead.
    if (instant) {
      const q = questions[index];
      if (q) {
        onRecordAnswers([
          {
            cardId: q.card.id,
            slot: paperSlot,
            picked: origLetter,
            correct: origLetter === q.correctOrig,
          },
        ]);
      }
    }
  }

  function submit(byTimeout = false) {
    const raw = Math.floor((Date.now() - startedAt.current) / 1000);
    const duration = limitSec !== null ? Math.min(raw, limitSec) : raw;
    setTimedOut(byTimeout);
    setFinalDuration(duration);
    setElapsed(duration);
    elapsedRef.current = duration;
    setDraftPhase("result");
    setPhase("result");
    if (!statsRecordedRef.current) {
      statsRecordedRef.current = true;
      // Blanks count as wrong for review; in real-exam mode answered
      // questions are recorded here too (instant mode already did).
      const items = questions
        .map((q, i) => ({ q, picked: answers[i] ?? null }))
        .filter(({ picked }) => !instant || picked === null)
        .map(({ q, picked }) => ({
          cardId: q.card.id,
          slot: paperSlot,
          picked,
          correct: picked !== null && picked === q.correctOrig,
        }));
      if (items.length > 0) onRecordAnswers(items);
    }
    if (!recordedRef.current) {
      recordedRef.current = true;
      recordMutation.mutate({
        scopeLabel,
        total: questions.length,
        correct: correctCount,
        durationSec: duration,
      });
    }
  }

  function discardDraft() {
    setQuestions([]);
    setAnswers([]);
    setIndex(0);
    setScopeLabel("");
    setElapsed(0);
    elapsedRef.current = 0;
    setConfirmDiscard(false);
    recordedRef.current = false;
    statsRecordedRef.current = false;
    onExamStateChange(null);
    saveMutateRef.current(null);
    setPhase("setup");
  }

  function resumeDraft() {
    setConfirmDiscard(false);
    if (draftPhase === "taking") {
      startedAt.current = Date.now() - elapsedRef.current * 1000;
    }
    setPhase(draftPhase);
  }

  function switchSlot(next: Slot) {
    if (next === slot) return;
    setSlot(next);
    setCount(40);
    if (next !== "deck") setOnlyWeak(false);
    if (next === "exam40" || next === "deche40") setChapter(0);
  }

  if (isLoading) {
    return (
      <p className="mx-auto w-full max-w-2xl px-4 py-16 text-center text-[var(--dim)]">
        Đang tải bộ thẻ…
      </p>
    );
  }

  if (phase === "taking") {
    const q = questions[index];
    if (!q) return null;
    const remaining =
      limitSec !== null ? Math.max(0, limitSec - elapsed) : null;
    const timeUrgent = remaining !== null && remaining <= 60;
    const timeWarning =
      remaining !== null && remaining > 60 && remaining <= 300;
    const pickedHere = answers[index] ?? null;
    const showColors = instant && pickedHere !== null;
    const pickedCorrect = pickedHere === q.correctOrig;
    const correctShownLetter =
      q.options.find((o) => o.origLetter === q.correctOrig)?.letter ?? "";
    const flaggedHere = flagged[index] ?? false;
    const flaggedCount = flagged.filter(Boolean).length;
    const toggleFlag = () =>
      setFlagged((prev) => {
        const next = [...prev];
        next[index] = !(next[index] ?? false);
        return next;
      });
    const goNext = () => {
      if (index >= questions.length - 1) setShowSummary(true);
      else setIndex(index + 1);
    };

    const lightVars = {
      "--bg": "#eef2f7",
      "--surface": "#ffffff",
      "--surface-alt": "#e8edf5",
      "--text": "#17233b",
      "--dim": "#5b6b82",
      "--border": "#dbe3ef",
      "--accent": "#1d6fe0",
      "--on-accent": "#ffffff",
      "--accent-soft": "#e3eefc",
      "--gold": "#b98a1f",
      "--gold-soft": "#f7ecd2",
      "--green": "#2f7d4f",
      "--green-soft": "#e2efe4",
      colorScheme: "light",
    } as React.CSSProperties;

    const timerBox = (
      <div className="flex shrink-0 items-center gap-1.5">
        <p
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold tabular-nums ${
            timeUrgent
              ? "animate-pulse border-red-500 bg-red-50 font-bold text-red-600"
              : timeWarning
                ? "border-amber-500 bg-amber-50 font-bold text-amber-700"
                : "border-slate-200 bg-slate-50 text-slate-800"
          }`}
          role="timer"
          aria-label={
            remaining !== null
              ? `Thời gian còn lại ${formatCountdown(remaining)}`
              : `Thời gian đã làm ${formatDuration(elapsed)}`
          }
        >
          <span aria-hidden="true">⏱</span>
          {showTimer
            ? remaining !== null
              ? formatCountdown(remaining)
              : formatDuration(elapsed)
            : "--:--"}
        </p>
        <button
          type="button"
          onClick={() => setShowTimer((v) => !v)}
          aria-pressed={!showTimer}
          className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
        >
          {showTimer ? "Ẩn" : "Mở"}
        </button>
      </div>
    );

    const examHeader = (
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 shadow-[0_1px_8px_rgba(15,40,80,0.06)] backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 sm:flex-nowrap sm:px-5">
          <button
            type="button"
            onClick={() => setPhase("setup")}
            className="shrink-0 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            ← Quay lại
          </button>
          <div className="order-3 min-w-0 w-full sm:order-none sm:w-auto sm:flex-1">
            <p className="truncate font-display text-[15px] font-bold text-slate-900">
              {scopeLabel}
            </p>
            <div className="mt-1 flex items-center gap-2">
              <div
                className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-200"
                role="progressbar"
                aria-valuenow={answeredCount}
                aria-valuemin={0}
                aria-valuemax={questions.length}
                aria-label="Số câu đã trả lời"
              >
                <div
                  className="h-full rounded-full bg-blue-600 transition-[width] duration-300"
                  style={{
                    width: `${questions.length ? (answeredCount / questions.length) * 100 : 0}%`,
                  }}
                />
              </div>
              <span className="shrink-0 text-[13px] font-medium tabular-nums text-slate-500">
                Đã làm {answeredCount}/{questions.length}
              </span>
            </div>
          </div>
          {timerBox}
        </div>
      </header>
    );

    const navGrid = (
      <div>
        <div
          className="grid grid-cols-8 gap-1.5 sm:grid-cols-10 lg:grid-cols-5"
          role="group"
          aria-label="Điều hướng bài thi, chuyển nhanh tới câu"
        >
          {questions.map((qq, i) => {
            const a = answers[i] ?? null;
            const isFlagged = flagged[i] ?? false;
            const stateLabel =
              a === null
                ? "chưa trả lời"
                : instant
                  ? a === qq.correctOrig
                    ? "đã trả lời đúng"
                    : "đã trả lời sai"
                  : "đã trả lời";
            const isCurrent = i === index && !showSummary;
            return (
              <button
                key={i}
                type="button"
                aria-label={`Câu ${i + 1}, ${stateLabel}${isFlagged ? ", đã đặt cờ" : ""}`}
                aria-current={isCurrent ? "true" : undefined}
                onClick={() => {
                  setShowSummary(false);
                  setIndex(i);
                }}
                className={`relative h-10 rounded-lg border-2 text-sm font-semibold tabular-nums transition-colors ${
                  isCurrent
                    ? "border-blue-700 bg-blue-600 text-white shadow-[0_0_0_2px_#bfdbfe]"
                    : a !== null && instant && a !== qq.correctOrig
                      ? "border-red-300 bg-red-50 text-red-600 hover:bg-red-100"
                      : a !== null
                        ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                        : "border-slate-200 bg-white text-slate-500 hover:border-blue-300 hover:text-blue-700"
                } ${isFlagged && !isCurrent ? "ring-2 ring-amber-400 ring-offset-1" : ""}`}
              >
                {i + 1}
                {isFlagged && (
                  <span
                    aria-hidden="true"
                    className={`absolute -right-1 -top-2 text-[11px] leading-none ${isCurrent ? "text-amber-300" : "text-amber-500"}`}
                  >
                    ⚑
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <ul className="mt-3 space-y-1 text-[13px] text-slate-500">
          {!showSummary && (
            <li className="flex items-center gap-2">
              <span className="h-3.5 w-3.5 rounded border-2 border-blue-700 bg-blue-600" />
              Đang ở câu này
            </li>
          )}
          <li className="flex items-center gap-2">
            <span className="h-3.5 w-3.5 rounded border-2 border-emerald-300 bg-emerald-50" />
            Đã trả lời ({answeredCount})
          </li>
          <li className="flex items-center gap-2">
            <span className="h-3.5 w-3.5 rounded border-2 border-slate-200 bg-white" />
            Chưa trả lời ({blankCount})
          </li>
          <li className="flex items-center gap-2">
            <span className="flex h-3.5 w-3.5 items-center justify-center rounded border-2 border-slate-200 bg-white text-[10px] text-amber-500 ring-2 ring-amber-400">
              ⚑
            </span>
            Đặt cờ xem lại ({flaggedCount})
          </li>
        </ul>
      </div>
    );

    const navAside = (
      <aside className="hidden lg:block">
        <div className="sticky top-[76px] rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_14px_rgba(15,40,80,0.06)]">
          <h2 className="font-display text-[15px] font-bold text-slate-900">
            Điều hướng bài thi
          </h2>
          <p className="mb-3 mt-0.5 text-[13px] text-slate-500">
            Đã làm {answeredCount}/{questions.length} · Còn trống {blankCount}
            {flaggedCount > 0 ? ` · ⚑ ${flaggedCount}` : ""}
          </p>
          {navGrid}
          <button
            type="button"
            onClick={() => setShowSummary(true)}
            className="mt-4 w-full rounded-xl bg-blue-600 px-4 py-3 font-display font-bold text-white hover:bg-blue-700"
          >
            Nộp bài
          </button>
          <p className="mt-2 text-center text-[12px] leading-snug text-slate-400">
            Bài tự lưu, thoát ra vào lại vẫn làm tiếp đúng câu này.
          </p>
        </div>
      </aside>
    );

    const navMobile = (
      <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-[0_2px_14px_rgba(15,40,80,0.06)] lg:hidden">
        <summary className="cursor-pointer font-display text-[15px] font-bold text-slate-900">
          Điều hướng bài thi · đã làm {answeredCount}/{questions.length}
          {flaggedCount > 0 ? ` · ⚑ ${flaggedCount}` : ""}
        </summary>
        <div className="mt-3">{navGrid}</div>
        <button
          type="button"
          onClick={() => setShowSummary(true)}
          className="mt-4 w-full rounded-xl bg-blue-600 px-4 py-3 font-display font-bold text-white"
        >
          Nộp bài
        </button>
      </details>
    );

    if (showSummary) {
      return (
        <div style={lightVars} className="min-h-dvh bg-[#eef2f7] text-slate-900">
          {examHeader}
          <div className="mx-auto grid w-full max-w-6xl gap-4 px-3 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:py-6">
            <main className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_14px_rgba(15,40,80,0.06)] sm:p-7">
              <h2 className="font-display text-xl font-extrabold">
                Tóm tắt bài làm
              </h2>
              <p className="mt-1 text-sm text-slate-500">{scopeLabel}</p>
              <p className="mt-3 text-[15px]" role="status">
                Đã trả lời <strong>{answeredCount}</strong>/{questions.length}{" "}
                câu · Chưa trả lời <strong>{blankCount}</strong> câu
                {flaggedCount > 0 ? (
                  <>
                    {" "}
                    · ⚑ Đặt cờ <strong>{flaggedCount}</strong> câu
                  </>
                ) : null}
                {instant ? (
                  <>
                    {" "}
                    · Đúng <strong>{correctCount}</strong> · Sai{" "}
                    <strong>{wrongAnsweredCount}</strong>
                  </>
                ) : null}
              </p>
              {blankCount > 0 && (
                <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
                  Còn {blankCount} câu chưa trả lời. Bấm số câu ở điều hướng
                  để quay lại làm, hoặc nộp luôn.
                </p>
              )}
              <div className="mt-4 lg:hidden">{navGrid}</div>
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                {questions.map((_qq, i) => {
                  const a = answers[i] ?? null;
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        onClick={() => {
                          setShowSummary(false);
                          setIndex(i);
                        }}
                        className={`flex w-full items-center gap-3 rounded-xl border-2 px-3.5 py-2.5 text-left text-sm ${
                          a === null
                            ? "border-amber-300 bg-amber-50 hover:bg-amber-100"
                            : "border-slate-200 bg-white hover:border-blue-300"
                        }`}
                        aria-label={`Mở câu ${i + 1}, ${a === null ? "chưa trả lời" : "đã trả lời"}${flagged[i] ? ", đã đặt cờ" : ""}`}
                      >
                        <span className="shrink-0 font-display font-bold">
                          Câu {i + 1}
                        </span>
                        <span
                          className={
                            a === null
                              ? "font-semibold text-amber-700"
                              : "font-medium text-emerald-700"
                          }
                        >
                          {a === null ? "Chưa trả lời" : "✓ Đã trả lời"}
                        </span>
                        {flagged[i] && (
                          <span className="ml-auto text-amber-500">⚑</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </main>
            <aside className="hidden lg:block">
              <div className="sticky top-[76px] rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_14px_rgba(15,40,80,0.06)]">
                <h2 className="mb-3 font-display text-[15px] font-bold">
                  Điều hướng bài thi
                </h2>
                {navGrid}
              </div>
            </aside>
          </div>
          <div className="sticky bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
            <div className="mx-auto flex w-full max-w-6xl items-stretch justify-between gap-3 px-3 py-3 sm:px-5">
              <button
                type="button"
                onClick={() => setShowSummary(false)}
                className="rounded-xl border border-slate-300 bg-white px-5 py-3 font-display font-bold text-slate-700 hover:bg-slate-50"
              >
                ← Quay lại làm bài
              </button>
              <button
                type="button"
                onClick={() => submit()}
                className="rounded-xl bg-blue-600 px-6 py-3 font-display font-bold text-white hover:bg-blue-700"
              >
                {blankCount > 0
                  ? `Nộp bài (còn ${blankCount} câu trống)`
                  : "Nộp bài"}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div style={lightVars} className="min-h-dvh bg-[#eef2f7] text-slate-900">
        {examHeader}
        <div className="mx-auto grid w-full max-w-6xl gap-4 px-3 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:py-6">
          <div className="min-w-0 space-y-4">
            {navMobile}
            {instant && (
              <ScoreTally
                correct={correctCount}
                wrong={wrongAnsweredCount}
                rest={blankCount}
                restLabel="○ Chưa làm"
              />
            )}
            {timeUrgent && remaining !== null && (
              <p
                role="status"
                className="rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-center font-display text-sm font-bold text-red-600"
              >
                Còn {remaining} giây — hết giờ bài tự nộp!
              </p>
            )}
            {saveError && (
              <p className="text-center text-[13px] font-medium text-red-600">
                Chưa lưu được bài dở — kiểm tra kết nối.
              </p>
            )}

            <main
              key={index}
              className="card-face-anim rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_14px_rgba(15,40,80,0.06)] sm:p-7"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-blue-600 px-3 py-1 font-display text-sm font-bold text-white">
                  Câu {index + 1}/{questions.length}
                </span>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-[13px] font-medium text-slate-600">
                  Chương {q.card.chapter} · {q.card.source}
                  {q.card.facultyNumber !== undefined
                    ? ` · Câu gốc ${q.card.facultyNumber}/87`
                    : ""}
                  {q.card.exam40Number !== undefined
                    ? ` · Câu gốc ${q.card.exam40Number}/40`
                    : ""}
                  {q.card.deche40Number !== undefined
                    ? ` · Câu ${q.card.deche40Number}/40`
                    : ""}
                </span>
                <span
                  className={`rounded-full px-3 py-1 text-[13px] font-semibold ${
                    pickedHere !== null
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-amber-50 text-amber-700"
                  }`}
                >
                  {pickedHere !== null ? "✓ Đã trả lời" : "Chưa trả lời"}
                </span>
                <button
                  type="button"
                  aria-pressed={flaggedHere}
                  aria-label={
                    flaggedHere
                      ? `Bỏ cờ câu ${index + 1}`
                      : `Đặt cờ câu ${index + 1}`
                  }
                  onClick={toggleFlag}
                  className={`ml-auto rounded-full border-2 px-3.5 py-1 text-sm font-semibold ${
                    flaggedHere
                      ? "border-amber-400 bg-amber-50 text-amber-700"
                      : "border-slate-200 bg-white text-slate-500 hover:border-amber-300 hover:text-amber-600"
                  }`}
                >
                  ⚑ {flaggedHere ? "Đã đặt cờ" : "Đặt cờ"}
                </button>
              </div>

              {q.card.confidence === "uncertain" && (
                <p className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
                  <span className="font-display font-bold">
                    * Đáp án chưa chắc
                  </span>{" "}
                  — đáp án suy từ giáo trình, không phải đáp án chính thức của
                  khoa. Chấm theo đáp án suy này.
                </p>
              )}

              <div className="mt-4">
                <QuestionText
                  text={q.card.question}
                  className="text-[17px] font-medium leading-relaxed text-slate-900"
                />
              </div>

              <div
                className="mt-5 space-y-2.5"
                role="radiogroup"
                aria-label={`Đáp án câu ${index + 1}`}
              >
                {q.options.map((opt) => {
                  const isPicked = pickedHere === opt.origLetter;
                  const isCorrectOpt = opt.origLetter === q.correctOrig;
                  const cardCls = showColors
                    ? isCorrectOpt
                      ? "border-emerald-500 bg-emerald-50"
                      : isPicked
                        ? "border-red-500 bg-red-50"
                        : "border-slate-200 bg-white"
                    : isPicked
                      ? "border-blue-600 bg-blue-50 shadow-[0_0_0_2px_#bfdbfe]"
                      : "border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/50";
                  const badgeCls = showColors
                    ? isCorrectOpt
                      ? "bg-emerald-500 text-white"
                      : isPicked
                        ? "bg-red-500 text-white"
                        : "bg-slate-100 text-slate-600"
                    : isPicked
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 text-slate-600";
                  return (
                    <button
                      key={opt.origLetter}
                      type="button"
                      role="radio"
                      aria-checked={isPicked}
                      aria-label={`${opt.letter}. ${opt.text}`}
                      onClick={() => pickAnswer(opt.origLetter)}
                      className={`flex w-full items-start gap-3 rounded-xl border-2 px-4 py-3.5 text-left text-[16px] leading-relaxed text-slate-900 transition-colors ${cardCls}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-display text-[15px] font-bold ${badgeCls}`}
                      >
                        {opt.letter}
                      </span>
                      <span className="min-w-0 flex-1 whitespace-pre-wrap pt-0.5">
                        {opt.text}
                        {showColors && isCorrectOpt && (
                          <span className="ml-2 font-display text-sm font-bold text-emerald-600">
                            ✓ Đúng
                          </span>
                        )}
                        {showColors && isPicked && !isCorrectOpt && (
                          <span className="ml-2 font-display text-sm font-bold text-red-600">
                            ✗ Sai
                          </span>
                        )}
                      </span>
                      {isPicked && !showColors && (
                        <span
                          aria-hidden="true"
                          className="pt-1 font-display font-bold text-blue-600"
                        >
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {showColors && (
                <FeedbackBanner
                  correct={pickedCorrect}
                  correctLetter={correctShownLetter}
                  note={`Đúng ${correctCount} · Sai ${wrongAnsweredCount} · Chưa làm ${blankCount}`}
                />
              )}
              {showColors && pickedHere !== null && (
                <ExplanationBox
                  key={`${q.card.id}-${pickedHere}`}
                  cardId={q.card.id}
                  slot={slotOfCard(q.card)}
                  picked={pickedHere}
                />
              )}
              {showColors && q.card.note.trim() !== "" && (
                <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
                  <p className="text-sm font-semibold text-amber-800">
                    {q.card.confidence === "uncertain"
                      ? "Vì sao đáp án này chưa chắc"
                      : "Lưu ý đáp án"}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed text-slate-900">
                    {q.card.note}
                  </p>
                </div>
              )}
              <p className="mt-5 hidden text-[13px] text-slate-400 lg:block">
                Phím tắt: A–D hoặc 1–4 chọn đáp án, ←/→ chuyển câu. Bài tự
                lưu, đồng hồ tạm dừng khi thoát.
              </p>
            </main>
          </div>

          {navAside}
        </div>

        <div className="sticky bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex w-full max-w-6xl items-stretch gap-3 px-3 py-3 sm:px-5">
            <button
              type="button"
              disabled={index === 0}
              onClick={() => setIndex(index - 1)}
              className="flex-1 rounded-xl border border-slate-300 bg-white px-5 py-3 font-display font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 sm:flex-none sm:px-8"
            >
              ← Câu trước
            </button>
            <span className="hidden items-center text-sm font-medium tabular-nums text-slate-500 sm:flex">
              Câu {index + 1}/{questions.length}
            </span>
            <button
              type="button"
              onClick={goNext}
              className="flex-1 rounded-xl bg-blue-600 px-5 py-3 font-display font-bold text-white hover:bg-blue-700 sm:ml-auto sm:flex-none sm:px-8"
            >
              {index >= questions.length - 1
                ? "Tóm tắt & nộp bài →"
                : "Câu tiếp →"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "result") {
    const total = questions.length;
    const pct = total ? Math.round((correctCount / total) * 100) : 0;
    const wrongOnly = wrongAnsweredCount;
    const byChapter = new Map<number, { correct: number; total: number }>();
    for (const r of results) {
      const entry = byChapter.get(r.question.card.chapter) ?? {
        correct: 0,
        total: 0,
      };
      entry.total += 1;
      if (r.isCorrect) entry.correct += 1;
      byChapter.set(r.question.card.chapter, entry);
    }
    const uncertainResults = results.filter(
      (r) => r.question.card.confidence === "uncertain",
    );
    const uncertainCorrect = uncertainResults.filter(
      (r) => r.isCorrect,
    ).length;
    // Đúng và sai tách riêng thành hai danh sách để coi lại từng chồng.
    const scrollToList = (id: string) => {
      const el = document.getElementById(id);
      if (el instanceof HTMLDetailsElement) el.open = true;
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    const renderResultItem = (
      r: (typeof results)[number],
      i: number,
    ) => {
      const card = r.question.card;
      const pickedOpt = card.options.find((o) => o.letter === r.picked);
      const correctOpt = card.options.find(
        (o) => o.letter === r.question.correctOrig,
      );
      return (
        <li
          key={`${card.id}-${i}`}
          className={`rounded-[var(--radius)] border px-4 py-3 ${
            r.isCorrect
              ? "border-[var(--green)] bg-[var(--surface)]"
              : "border-[var(--accent)] bg-[var(--surface)]"
          }`}
        >
          <p className="text-[13px]">
            <span className="font-display font-bold uppercase tracking-wide text-[var(--accent)]">
              Chương {card.chapter}
            </span>
            <span className="text-[var(--dim)]"> · {card.source}</span>
            {card.facultyNumber !== undefined && (
              <span className="text-[var(--dim)]">
                {" "}
                · Câu gốc {card.facultyNumber}/87
              </span>
            )}
            {card.exam40Number !== undefined && (
              <span className="text-[var(--dim)]">
                {" "}
                · Câu gốc {card.exam40Number}/40
              </span>
            )}
            {card.deche40Number !== undefined && (
              <span className="text-[var(--dim)]">
                {" "}
                · Câu {card.deche40Number}/40
              </span>
            )}
            {card.confidence === "uncertain" && (
              <span className="ml-1 rounded-full bg-[var(--gold-soft)] px-2 py-0.5 font-display font-bold text-[var(--gold)]">
                * Chưa chắc
              </span>
            )}
          </p>
          <div className="mt-1">
            <QuestionText
              text={card.question}
              className="font-display text-[15px] font-semibold leading-relaxed text-[var(--text)]"
            />
          </div>
          {r.isCorrect ? (
            <p className="mt-2 text-[15px] font-medium leading-relaxed text-[var(--green)]">
              ✓ Bro chọn đúng: {pickedOpt?.text ?? r.picked}
              {card.confidence === "uncertain" &&
                " (đáp án suy, chưa chắc)"}
            </p>
          ) : (
            <>
              <p className="mt-2 text-[15px] leading-relaxed text-[var(--accent)]">
                {pickedOpt
                  ? `✗ Bro chọn: ${pickedOpt.text}`
                  : "○ Bro bỏ trống câu này."}
              </p>
              <p className="mt-1 text-[15px] font-medium leading-relaxed text-[var(--green)]">
                ✓ Đáp án đúng: {correctOpt?.text ?? r.question.correctOrig}
                {card.confidence === "uncertain" &&
                  " (đáp án suy, chưa chắc)"}
              </p>
            </>
          )}
          {card.note.trim() !== "" && (
            <p className="mt-2 rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-3 py-2 text-sm leading-relaxed text-[var(--text)]">
              <span className="font-semibold text-[var(--gold)]">
                {card.confidence === "uncertain"
                  ? "Vì sao chưa chắc: "
                  : "Lưu ý đáp án: "}
              </span>
              {card.note}
            </p>
          )}
          <ExplanationBox
            cardId={card.id}
            slot={slotOfCard(card)}
            picked={r.picked}
          />
        </li>
      );
    };
    return (
      <section
        aria-label="Kết quả thi thử"
        className="mx-auto mt-5 w-full max-w-2xl px-4 pb-10"
      >
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 py-5 text-center shadow-[0_2px_14px_rgba(28,25,23,0.08)]">
          <p className="text-sm text-[var(--dim)]">{scopeLabel}</p>
          {timedOut && (
            <p className="mt-2 font-display font-bold text-[var(--accent)]">
              Hết giờ — bài đã tự nộp
            </p>
          )}
          <p className="mt-1 font-display text-4xl font-extrabold text-[var(--text)]">
            {correctCount}
            <span className="text-[var(--dim)]"> / {total}</span>
            <span className="ml-2 text-2xl text-[var(--accent)]">{pct}%</span>
          </p>
          <ScoreTally
            className="mt-4"
            correct={correctCount}
            wrong={wrongOnly}
            rest={blankCount}
            restLabel="○ Bỏ trống"
            onCorrect={() => scrollToList("result-correct-list")}
            onWrong={() => scrollToList("result-wrong-list")}
            correctAriaLabel={`Coi lại ${correctCount} câu đúng`}
            wrongAriaLabel={`Coi lại ${wrongResults.length} câu sai và bỏ trống`}
          />
          <p className="mt-3 text-sm text-[var(--dim)]">
            Thời gian {formatDuration(finalDuration)}
            {limitSec !== null ? ` / ${limitSec / 60} phút` : ""} · trung bình{" "}
            {total ? Math.round(finalDuration / total) : 0} giây/câu
          </p>
          {byChapter.size > 1 && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              {[...byChapter.entries()]
                .sort((a, b) => a[0] - b[0])
                .map(([ch, v]) => `Chương ${ch}: đúng ${v.correct}/${v.total}`)
                .join(" · ")}
            </p>
          )}
          {paperSlot === "faculty87" && (
            <p className="mt-3 rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-3 py-2 text-left text-sm leading-relaxed text-[var(--text)]">
              Chấm theo đáp án suy từ giáo trình, không phải đáp án chính thức
              của khoa.
              {uncertainResults.length > 0 &&
                ` Trong bài này có ${uncertainResults.length} câu * chưa chắc, bro đúng ${uncertainCorrect}/${uncertainResults.length} câu đó theo đáp án suy.`}
            </p>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={discardDraft}
            className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-3 font-display font-semibold text-[var(--on-accent)]"
          >
            Thi đề mới
          </button>
          <button
            type="button"
            disabled={wrongResults.length === 0}
            onClick={() =>
              startExam(
                wrongResults.map((r) => r.question.card),
                paperSlot === "faculty87"
                  ? "87 câu tài liệu khoa · Làm lại câu sai"
                  : paperSlot === "exam40"
                    ? "Đề thi UTEx 27/12 · Làm lại câu sai"
                    : paperSlot === "deche40"
                      ? "Đề chế mới 31/12 · Làm lại câu sai"
                    : "Làm lại câu sai",
                paperSlot,
                instant,
              )
            }
            className="rounded-[var(--radius)] border border-[var(--accent)] px-4 py-3 font-display font-semibold text-[var(--accent)] disabled:opacity-40"
          >
            Làm lại {wrongResults.length} câu sai/trống
          </button>
        </div>
        <button
          type="button"
          onClick={() => onGoReview("wrong")}
          className="mt-2 w-full rounded-[var(--radius)] border border-[var(--green)] bg-[var(--green-soft)] px-4 py-2.5 font-display font-semibold text-[var(--green)]"
        >
          Vào Ôn lại: vòng ôn câu sai, xem lại câu đúng/sai
        </button>
        {paperSlot === "deck" && (
          <>
            <button
              type="button"
              disabled={marked || markMutation.isPending}
              onClick={() =>
                markMutation.mutate(
                  results.map((r) => ({
                    cardId: r.question.card.id,
                    status: r.isCorrect
                      ? ("known" as const)
                      : ("unknown" as const),
                  })),
                )
              }
              className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)] disabled:opacity-60"
            >
              {marked
                ? "Đã đánh dấu: câu đúng = đã thuộc, câu sai/trống = chưa thuộc ✓"
                : markMutation.isPending
                  ? "Đang đánh dấu…"
                  : "Đánh dấu tiến độ theo bài này (đúng = đã thuộc, sai = chưa thuộc)"}
            </button>
            {markMutation.isError && (
              <p
                role="alert"
                className="mt-2 text-center text-sm text-[var(--accent)]"
              >
                Đánh dấu chưa được. Kiểm tra kết nối rồi thử lại.
              </p>
            )}
          </>
        )}

        {uncertainResults.length > 0 && (
          <details className="mt-6 rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-4 py-3">
            <summary className="cursor-pointer font-display font-bold text-[var(--text)]">
              Câu * đáp án chưa chắc trong bài này ({uncertainResults.length})
              — đúng {uncertainCorrect}, sai/trống{" "}
              {uncertainResults.length - uncertainCorrect}
            </summary>
            <ul className="mt-3 space-y-3">
              {uncertainResults.map((r) => (
                <li key={r.question.card.id} className="text-sm leading-relaxed text-[var(--text)]">
                  <strong>
                    Câu gốc {r.question.card.facultyNumber}*
                  </strong>{" "}
                  — {r.isCorrect ? "bro đúng" : r.picked ? "bro sai" : "bro bỏ trống"}{" "}
                  theo đáp án suy. {r.question.card.uncertainReason}
                </li>
              ))}
            </ul>
          </details>
        )}

        {/* Đúng / sai tách riêng hai danh sách để coi lại từng chồng. */}
        {wrongResults.length > 0 ? (
          <details
            id="result-wrong-list"
            open
            className="mt-6 scroll-mt-4 rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-3"
          >
            <summary className="cursor-pointer font-display text-lg font-bold text-[var(--accent)]">
              ✗ Câu sai / bỏ trống ({wrongResults.length}) — sai {wrongOnly},
              trống {blankCount}
            </summary>
            <ul className="mt-3 space-y-3">
              {wrongResults.map(renderResultItem)}
            </ul>
          </details>
        ) : (
          <p
            id="result-wrong-list"
            className="mt-6 scroll-mt-4 text-center font-display text-lg font-bold text-[var(--green)]"
          >
            Đúng hết {total} câu, sai 0, trống 0. Quá oke!
          </p>
        )}
        {correctResults.length > 0 && (
          <details
            id="result-correct-list"
            className="mt-4 scroll-mt-4 rounded-[var(--radius)] border border-[var(--green)] bg-[var(--green-soft)] px-4 py-3"
          >
            <summary className="cursor-pointer font-display text-lg font-bold text-[var(--green)]">
              ✓ Câu đúng ({correctResults.length}) — bấm để coi lại
            </summary>
            <ul className="mt-3 space-y-3">
              {correctResults.map(renderResultItem)}
            </ul>
          </details>
        )}
      </section>
    );
  }

  // Setup phase.
  const attempts = attemptsQuery.data?.attempts ?? [];
  return (
    <section
      aria-label="Thi thử xáo câu"
      className="mx-auto mt-5 w-full max-w-2xl px-4 pb-10"
    >
      {hasDraft && (
        <div className="mb-5 rounded-[var(--radius)] border border-[var(--green)] bg-[var(--green-soft)] px-4 py-4">
          <p className="font-display text-base font-bold text-[var(--text)]">
            {draftPhase === "result"
              ? "Bài vừa nộp đang chờ xem kết quả"
              : "Bài đang làm dở — chưa mất đâu"}
          </p>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            {scopeLabel} · đang ở câu {index + 1}/{questions.length} ·{" "}
            {instant
              ? `đúng ${correctCount} · sai ${wrongAnsweredCount} · chưa làm ${blankCount}`
              : `đã trả lời ${answeredCount} · chưa trả lời ${blankCount}`}{" "}
            · đã làm {formatDuration(Math.floor(elapsed))}
            {limitSec !== null
              ? ` · còn ${formatCountdown(Math.max(0, limitSec - Math.floor(elapsed)))}`
              : ""}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={resumeDraft}
              className="rounded-[var(--radius)] bg-[var(--green)] px-4 py-3 font-display font-bold text-white"
            >
              {draftPhase === "result"
                ? "Xem kết quả"
                : "Tiếp tục làm bài dở"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (confirmDiscard) discardDraft();
                else setConfirmDiscard(true);
              }}
              onBlur={() => setConfirmDiscard(false)}
              className="rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--surface)] px-4 py-3 font-display font-semibold text-[var(--accent)]"
            >
              {confirmDiscard ? "Chạm nữa để bỏ bài dở" : "Bỏ bài dở"}
            </button>
          </div>
        </div>
      )}

      <p className="text-sm leading-relaxed text-[var(--dim)]">
        Làm bài kiểu Moodle UTEx: 40 câu một bài, hiện từng câu, chọn đáp án
        rồi bấm <strong>Trang tiếp</strong>, câu cuối qua trang tóm tắt rồi
        mới nộp. Bài đang làm tự lưu: thoát ra vào lại vẫn tiếp tục đúng câu,
        đúng số câu đã làm.
      </p>

      <h2 className="mt-5 font-display text-base font-bold text-[var(--text)]">
        Bộ câu hỏi
      </h2>
      <div
        className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2"
        role="group"
        aria-label="Chọn bộ câu hỏi"
      >
        <button
          type="button"
          aria-pressed={slot === "deck"}
          onClick={() => switchSlot("deck")}
          className={`rounded-[var(--radius)] border px-4 py-3 text-left ${
            slot === "deck"
              ? "border-[var(--accent)] bg-[var(--accent-soft)]"
              : "border-[var(--border)] bg-[var(--surface)]"
          }`}
        >
          <span className="block font-display text-[15px] font-bold text-[var(--text)]">
            Đề xáo từ 524 thẻ
          </span>
          <span className="mt-0.5 block text-sm text-[var(--dim)]">
            {eligibleDeck.length} câu trắc nghiệm chương 1–6
          </span>
        </button>
        <button
          type="button"
          aria-pressed={slot === "faculty87"}
          onClick={() => switchSlot("faculty87")}
          className={`rounded-[var(--radius)] border px-4 py-3 text-left ${
            slot === "faculty87"
              ? "border-[var(--accent)] bg-[var(--accent-soft)]"
              : "border-[var(--border)] bg-[var(--surface)]"
          }`}
        >
          <span className="block font-display text-[15px] font-bold text-[var(--text)]">
            87 câu tài liệu khoa
          </span>
          <span className="mt-0.5 block text-sm text-[var(--dim)]">
            Slot riêng, tách khỏi 524 thẻ · 40 câu xáo từ 87, hoặc trọn 87
          </span>
        </button>
        <button
          type="button"
          aria-pressed={slot === "exam40"}
          onClick={() => switchSlot("exam40")}
          className={`rounded-[var(--radius)] border px-4 py-3 text-left ${
            slot === "exam40"
              ? "border-[var(--accent)] bg-[var(--accent-soft)]"
              : "border-[var(--border)] bg-[var(--surface)]"
          }`}
        >
          <span className="block font-display text-[15px] font-bold text-[var(--text)]">
            Đề thi UTEx 27/12 · 40 câu
          </span>
          <span className="mt-0.5 block text-sm text-[var(--dim)]">
            Trọn 40 câu vừa thi, đúng thứ tự câu và đáp án gốc, 50 phút
          </span>
        </button>
        <button
          type="button"
          aria-pressed={slot === "deche40"}
          onClick={() => switchSlot("deche40")}
          className={`rounded-[var(--radius)] border px-4 py-3 text-left ${
            slot === "deche40"
              ? "border-[var(--accent)] bg-[var(--accent-soft)]"
              : "border-[var(--border)] bg-[var(--surface)]"
          }`}
        >
          <span className="block font-display text-[15px] font-bold text-[var(--text)]">
            Đề chế mới 31/12 · 40 câu
          </span>
          <span className="mt-0.5 block text-sm text-[var(--dim)]">
            Đề chế mới chương 1–6, đúng thứ tự câu và đáp án gốc, 50 phút
          </span>
        </button>
      </div>
      {slot === "deche40" && (
        <p className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm leading-relaxed text-[var(--text)]">
          40 câu chế mới ngày 31/12/2026 theo bản chất chương 1–6, đáp án đã
          đối chiếu giáo trình, kèm giải thích ở phần kết quả. Làm trọn 40
          câu trong 50 phút như thi thật.
        </p>
      )}
      {slot === "exam40" && (
        <p className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm leading-relaxed text-[var(--text)]">
          40 câu bài kiểm tra thường xuyên tối 27/12/2026, chép từ ảnh chụp
          màn hình UTEx, đáp án theo danh sách đối chiếu sau khi nộp. Câu 5,
          11, 35 đề lỗi phương án tự tham chiếu — ghi chú hiện ở kết quả.
        </p>
      )}
      {slot === "faculty87" && (
        <p className="mt-2 rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-3 py-2.5 text-sm leading-relaxed text-[var(--text)]">
          Tài liệu khoa không kèm đáp án chính thức: đáp án ở đây suy từ giáo
          trình (85 câu chắc, rà soát lại 27/12/2026). 2 câu đánh dấu{" "}
          <strong>* chưa chắc</strong> (52, 84) sẽ hiện dấu
          * ngay trong bài — đừng học thuộc như đáp án của khoa.
        </p>
      )}

      <h2 className="mt-5 font-display text-base font-bold text-[var(--text)]">
        Cách chấm
      </h2>
      <div
        className="mt-2 grid grid-cols-2 gap-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-1"
        role="group"
        aria-label="Cách chấm bài"
      >
        <button
          type="button"
          aria-pressed={instantChoice}
          onClick={() => setInstantChoice(true)}
          className={`rounded-[calc(var(--radius)-4px)] px-3 py-2 font-display text-[15px] font-semibold ${
            instantChoice
              ? "bg-[var(--accent)] text-[var(--on-accent)]"
              : "text-[var(--dim)]"
          }`}
        >
          Chấm ngay từng câu
        </button>
        <button
          type="button"
          aria-pressed={!instantChoice}
          onClick={() => setInstantChoice(false)}
          className={`rounded-[calc(var(--radius)-4px)] px-3 py-2 font-display text-[15px] font-semibold ${
            !instantChoice
              ? "bg-[var(--accent)] text-[var(--on-accent)]"
              : "text-[var(--dim)]"
          }`}
        >
          Thi thật, nộp mới chấm
        </button>
      </div>
      <p className="mt-2 text-sm text-[var(--dim)]">
        {instantChoice
          ? "Chọn đáp án là báo đúng xanh / sai đỏ ngay, trên đầu bài luôn hiện số câu đúng · sai · chưa làm."
          : "Không hiện đúng/sai khi đang làm; nộp bài xong mới báo số câu đúng · sai · bỏ trống."}
      </p>

      {slot !== "exam40" && slot !== "deche40" && (
        <>
      <h2 className="mt-5 font-display text-base font-bold text-[var(--text)]">
        Phạm vi
      </h2>
      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Phạm vi đề thi">
        <SetupChip
          active={chapter === 0}
          onClick={() => setChapter(0)}
          label={`Tất cả các chương (${slotCards.length})`}
        />
        {[1, 2, 3, 4, 5, 6].map((ch) => (
          <SetupChip
            key={ch}
            active={chapter === ch}
            onClick={() => setChapter(ch)}
            label={`Chương ${ch} (${chapterCounts[ch] ?? 0})`}
          />
        ))}
      </div>

      {slot === "faculty87" && (
        <>
          <h2 className="mt-5 font-display text-base font-bold text-[var(--text)]">
            Số câu
          </h2>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Số câu trong đề">
            {countChoices.map((n) => (
              <SetupChip
                key={n}
                active={count === n}
                onClick={() => setCount(n)}
                label={n === 87 ? "Trọn 87 câu" : `${n} câu`}
              />
            ))}
          </div>
        </>
      )}
        </>
      )}

      <h2 className="mt-5 font-display text-base font-bold text-[var(--text)]">
        Đếm giờ ngược
      </h2>
      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Giới hạn thời gian làm bài">
        {TIME_CHOICES.map((t) => (
          <SetupChip
            key={t}
            active={timeChoice === t}
            onClick={() => setTimeChoice(t)}
            label={
              t === -1
                ? `1 phút/câu (${examSize} phút)`
                : t === 0
                  ? "Không giới hạn"
                  : t === 50
                    ? "50 phút (như UTEx)"
                    : `${t} phút`
            }
          />
        ))}
      </div>
      <p className="mt-2 text-sm text-[var(--dim)]">
        Có giới hạn thì đồng hồ đếm ngược, hết giờ bài tự nộp. Còn 5 phút
        đồng hồ chuyển vàng, còn 1 phút chuyển đỏ. Thoát ra giữa chừng đồng
        hồ tạm dừng, vào lại chạy tiếp.
      </p>

      {slot === "deck" && (
        <label className="mt-5 flex cursor-pointer items-center gap-2.5 text-[15px] text-[var(--text)]">
          <input
            type="checkbox"
            aria-label="Chỉ lấy câu chưa thuộc hoặc chưa học"
            checked={onlyWeak}
            onChange={(e) => setOnlyWeak(e.target.checked)}
            className="h-5 w-5 accent-[var(--accent)]"
          />
          Chỉ lấy câu chưa thuộc hoặc chưa học
        </label>
      )}

      <button
        type="button"
        disabled={examSize === 0}
        onClick={startFromSetup}
        className="mt-5 w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-3.5 font-display text-lg font-bold text-[var(--on-accent)] disabled:opacity-40"
      >
        {examSize > 0
          ? `${hasDraft ? "Bắt đầu đề mới (bỏ bài dở)" : "Bắt đầu thi"} · ${examSize} câu${
              limitMinutesFor(examSize) !== null
                ? ` · ${limitMinutesFor(examSize)} phút`
                : ""
            }`
          : "Không có câu nào trong phạm vi này"}
      </button>
      {examSize > 0 && examSize < count && (
        <p className="mt-2 text-center text-sm text-[var(--dim)]">
          Phạm vi này chỉ có {pool.length} câu nên đề lấy hết {examSize} câu.
        </p>
      )}

      {attempts.length > 0 && (
        <>
          <h2 className="mt-8 font-display text-base font-bold text-[var(--text)]">
            Lịch sử thi thử
          </h2>
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4">
            {attempts.slice(0, 8).map((a) => (
              <li
                key={a.id}
                className="flex items-baseline justify-between gap-3 py-2.5 text-sm"
              >
                <span className="min-w-0">
                  <span className="font-display font-semibold text-[var(--text)]">
                    Đúng {a.correct}/{a.total}
                    <span className="text-[var(--accent)]">
                      {" "}
                      ({a.total ? Math.round((a.correct / a.total) * 100) : 0}%)
                    </span>
                    <span className="font-normal text-[var(--dim)]">
                      {" "}
                      · sai/trống {a.total - a.correct}
                    </span>
                  </span>
                  <span className="block truncate text-[var(--dim)]">
                    {a.scopeLabel}
                  </span>
                </span>
                <span className="shrink-0 text-right text-[var(--dim)]">
                  {new Date(a.takenAt).toLocaleString("vi-VN", {
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  <span className="block tabular-nums">
                    {formatDuration(a.durationSec)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function SetupChip({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-sm font-medium ${
        active
          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
          : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
      }`}
    >
      {label}
    </button>
  );
}
