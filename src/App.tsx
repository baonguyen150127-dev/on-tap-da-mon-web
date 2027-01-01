import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "./stubs";
import { api, type ApiResponse } from "./api";

import { ExamMode, slotOfCard, type ExamCard, type Slot } from "./ExamMode";
import { GenericSubject, type GenericTab } from "./GenericSubject";
import {
  ChapterCards,
  EmptySubject,
  SetCards,
  SubjectHeader,
  type SubjectInfo,
} from "./SubjectHome";
import {
  ReviewMode,
  type AnswerStat,
  type ReviewGroup,
} from "./ReviewMode";
import { TimerMode } from "./TimerMode";
import { QuestionText } from "./QuestionText";
import { ExplanationBox } from "./ExplanationBox";
import { AnswerOptions, FeedbackBanner, ScoreTally } from "./AnswerUI";

type DeckData = ApiResponse<typeof api, "getDeck">;
type Card = DeckData["cards"][number];
type Status = Card["status"];
type SavedState = ApiResponse<typeof api, "getSavedState">;

const TYPE_LABEL: Record<Card["type"], string> = {
  mcq: "Trắc nghiệm",
  true_false: "Đúng / Sai",
  fill: "Điền khuyết",
  matching: "Ghép nối",
};

const STATUS_LABEL: Record<Status, string> = {
  new: "Chưa học",
  known: "Đã thuộc",
  unknown: "Chưa thuộc",
};

const SOURCES = ["Moodle ôn tập chương", "Drive cô cho", "Đề minh họa"];

/** Lowercase + strip Vietnamese diacritics so search works without dấu. */
function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function shuffled<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
  let s = seed >>> 0 || 1;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const ai = a[i];
    const aj = a[j];
    if (ai !== undefined && aj !== undefined) {
      a[i] = aj;
      a[j] = ai;
    }
  }
  return a;
}

function countBy(cards: Card[], pred: (c: Card) => boolean): number {
  return cards.reduce((n, c) => (pred(c) ? n + 1 : n), 0);
}

export function App() {
  const queryClient = useQueryClient();
  const deckQuery = useQuery({
    queryKey: ["deck"],
    queryFn: () => api.getDeck({}),
  });
  const facultyQuery = useQuery({
    queryKey: ["faculty87"],
    queryFn: () => api.getFaculty87({}),
  });
  const exam40Query = useQuery({
    queryKey: ["exam40"],
    queryFn: () => api.getExam40({}),
  });
  const deche40Query = useQuery({
    queryKey: ["deche40"],
    queryFn: () => api.getDeche40({}),
  });
  const savedQuery = useQuery({
    queryKey: ["savedState"],
    queryFn: () => api.getSavedState({}),
  });
  const statsQuery = useQuery({
    queryKey: ["answerStats"],
    queryFn: () => api.listAnswerStats({}),
  });
  const subjectsQuery = useQuery({
    queryKey: ["subjects"],
    queryFn: () => api.getSubjects({}),
  });
  // Môn đang chọn + trang danh sách bài tập của môn (kiểu danh sách đề:
  // tiêu đề môn, thống kê, thẻ chương/bộ đề). TTHCM có dữ liệu sẵn;
  // LSĐ/KTCT trống, nạp câu hỏi là học được.
  const [subjectId, setSubjectId] = useState("tthcm");
  const [view, setView] = useState<"home" | "app">("home");
  const [homeSearch, setHomeSearch] = useState("");
  const [genericTab, setGenericTab] = useState<GenericTab>("study");
  const [genericChapter, setGenericChapter] = useState(0);
  const [genericKey, setGenericKey] = useState(0);
  const [examInitialSlot, setExamInitialSlot] = useState<Slot>("deck");
  const [examInitialChapter, setExamInitialChapter] = useState(0);
  const [examKey, setExamKey] = useState(0);
  const [showAddSubject, setShowAddSubject] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState("");
  const [newSubjectShort, setNewSubjectShort] = useState("");
  const subjectDeckQuery = useQuery({
    queryKey: ["subjectDeck", subjectId],
    queryFn: () => api.getSubjectDeck({ subjectId }),
    enabled: subjectId !== "tthcm",
  });
  const subjects: SubjectInfo[] = subjectsQuery.data?.subjects ?? [];
  const currentSubject: SubjectInfo =
    subjects.find((sub) => sub.id === subjectId) ?? {
      id: "tthcm",
      name: "Tư tưởng Hồ Chí Minh",
      shortName: "TTHCM",
      description: "",
      cardCount: 0,
      chapterCount: 0,
      knownCount: 0,
      wrongCount: 0,
      correctCount: 0,
      extraSets: [],
    };
  const createSubjectMutation = useMutation({
    mutationFn: () =>
      api.createSubject({
        name: newSubjectName.trim(),
        shortName: newSubjectShort.trim(),
        description: "",
      }),
    onSuccess: (res) => {
      setShowAddSubject(false);
      setNewSubjectName("");
      setNewSubjectShort("");
      void queryClient.invalidateQueries({ queryKey: ["subjects"] });
      setSubjectId(res.id);
      setView("home");
    },
    onError: () =>
      setActionError("Thêm môn chưa được. Kiểm tra tên môn rồi thử lại."),
  });
  function openSubject(id: string) {
    setSubjectId(id);
    setView("home");
  }
  function enterGeneric(tab: GenericTab, chapterNum = 0) {
    setGenericTab(tab);
    setGenericChapter(chapterNum);
    setGenericKey((n) => n + 1);
    setView("app");
  }
  function enterExam(slot: Slot, chapterNum = 0) {
    setExamInitialSlot(slot);
    setExamInitialChapter(chapterNum);
    setExamKey((n) => n + 1);
    setMode("exam");
    setView("app");
  }

  // One-time import of the verified deck file into the database.
  const seedMutation = useMutation({
    mutationFn: () => api.seedDeck({}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["deck"] }),
  });
  const seedStarted = useRef(false);
  useEffect(() => {
    if (
      deckQuery.data &&
      deckQuery.data.cards.length === 0 &&
      !seedStarted.current
    ) {
      seedStarted.current = true;
      seedMutation.mutate();
    }
  }, [deckQuery.data, seedMutation]);

  const [chapter, setChapter] = useState<number>(0); // 0 = tất cả
  const [source, setSource] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | Status | "wrong" | "starred"
  >("all");
  const [search, setSearch] = useState("");
  const [shuffleOn, setShuffleOn] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState(1);
  const [index, setIndex] = useState(0);
  // Instant feedback: picking an option reveals right/wrong immediately.
  // `revealed` is only for fill-in/matching cards, which have no options.
  const [selected, setSelected] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [mode, setMode] = useState<"study" | "exam" | "review" | "timer">(
    "study",
  );
  const [examTaking, setExamTaking] = useState(false);
  const [reviewActive, setReviewActive] = useState(false);
  // Chồng đúng/sai mở sẵn khi nhảy vào Ôn lại từ Học / kết quả thi.
  const [reviewGroup, setReviewGroup] = useState<ReviewGroup>("wrong");
  const goReviewPile = (group: "wrong" | "correct") => {
    setReviewGroup(group);
    setSubjectId("tthcm");
    setView("app");
    setMode("review");
  };
  const [statsBackfilled, setStatsBackfilled] = useState(false);
  // Session score: one entry per card answered in study mode (latest
  // attempt wins), so the running correct/wrong count is always visible.
  const [sessionResults, setSessionResults] = useState<
    Record<string, "correct" | "wrong">
  >({});
  const [hydrated, setHydrated] = useState(false);
  const [saveStateError, setSaveStateError] = useState(false);
  const skipIndexReset = useRef(false);

  const allCards = useMemo(() => deckQuery.data?.cards ?? [], [deckQuery.data]);
  const statById = useMemo(() => {
    const map = new Map<string, AnswerStat>();
    for (const stat of statsQuery.data?.stats ?? []) map.set(stat.cardId, stat);
    return map;
  }, [statsQuery.data]);
  const wrongCount = useMemo(
    () =>
      (statsQuery.data?.stats ?? []).filter(
        (s) => s.lastResult === "wrong" && s.subjectId === "tthcm",
      ).length,
    [statsQuery.data],
  );
  // The study tab only filters the 524 deck, so its chip counts deck only.
  const deckWrongCount = useMemo(
    () =>
      (statsQuery.data?.stats ?? []).filter(
        (s) =>
          s.lastResult === "wrong" &&
          s.slot === "deck" &&
          s.subjectId === "tthcm",
      ).length,
    [statsQuery.data],
  );

  const filtered = useMemo(() => {
    const q = fold(search.trim());
    const list = allCards.filter((c) => {
      if (chapter !== 0 && c.chapter !== chapter) return false;
      if (source !== "all" && c.source !== source) return false;
      if (statusFilter === "wrong") {
        if (statById.get(c.id)?.lastResult !== "wrong") return false;
      } else if (statusFilter === "starred") {
        if (!statById.get(c.id)?.starred) return false;
      } else if (statusFilter !== "all" && c.status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = fold(
          [c.question, c.answerText ?? "", ...c.options.map((o) => o.text)].join(
            " ",
          ),
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return shuffleOn ? shuffled(list, shuffleSeed) : list;
  }, [
    allCards,
    chapter,
    source,
    statusFilter,
    search,
    shuffleOn,
    shuffleSeed,
    statById,
  ]);

  const filterKey = `${chapter}|${source}|${statusFilter}|${search}|${shuffleOn}|${shuffleSeed}`;
  const lastFilterKey = useRef(filterKey);
  useEffect(() => {
    if (lastFilterKey.current !== filterKey) {
      lastFilterKey.current = filterKey;
      setIndex(0);
      setSelected(null);
      setRevealed(false);
    }
  }, [filterKey]);

  useEffect(() => {
    if (skipIndexReset.current) {
      skipIndexReset.current = false;
      return;
    }
    setSelected(null);
    setRevealed(false);
  }, [index]);

  useEffect(() => {
    if (filtered.length > 0 && index > 0 && index >= filtered.length) {
      setIndex(Math.max(0, filtered.length - 1));
    }
  }, [filtered.length, index]);

  const card: Card | undefined = filtered[index];

  const markMutation = useMutation({
    mutationFn: (args: { cardId: string; status: Status }) =>
      api.setCardStatus(args),
    onSuccess: () => {
      setActionError(null);
      queryClient.invalidateQueries({ queryKey: ["deck"] });
    },
    onError: () =>
      setActionError("Lưu trạng thái chưa được. Kiểm tra kết nối rồi thử lại."),
  });

  const resetMutation = useMutation({
    mutationFn: () => api.resetProgress({}),
    onSuccess: () => {
      setActionError(null);
      setConfirmReset(false);
      setSessionResults({});
      queryClient.invalidateQueries({ queryKey: ["deck"] });
    },
    onError: () =>
      setActionError("Đặt lại tiến độ chưa được. Thử lại sau."),
  });

  const saveStudyMutation = useMutation({
    mutationFn: (state: NonNullable<SavedState["study"]>) =>
      api.saveStudyState({ state }),
    onSuccess: () => setSaveStateError(false),
    onError: () => setSaveStateError(true),
  });
  const saveTimerMutation = useMutation({
    mutationFn: (state: NonNullable<SavedState["timer"]>) =>
      api.saveTimerState({ state }),
    onError: () => setSaveStateError(true),
  });
  const saveReviewMutation = useMutation({
    mutationFn: (state: SavedState["review"]) =>
      api.saveReviewState({ state }),
    onError: () => setSaveStateError(true),
  });
  const recordAnswersMutation = useMutation({
    mutationFn: (
      items: {
        cardId: string;
        subjectId?: string;
        slot: "deck" | "faculty87" | "exam40" | "deche40";
        picked: string | null;
        correct: boolean;
      }[],
    ) => api.recordAnswers({ items }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["answerStats"] });
      void queryClient.invalidateQueries({ queryKey: ["subjects"] });
    },
    onError: () => setSaveStateError(true),
  });
  const starMutation = useMutation({
    mutationFn: (args: {
      cardId: string;
      subjectId?: string;
      slot: "deck" | "faculty87" | "exam40" | "deche40";
      starred: boolean;
    }) => api.setStarred(args),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["answerStats"] }),
    onError: () => setSaveStateError(true),
  });
  const resetStatsMutation = useMutation({
    mutationFn: () => api.resetAnswerStats({}),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["answerStats"] }),
    onError: () => setSaveStateError(true),
  });

  function toggleStar(card: ExamCard, starred: boolean) {
    starMutation.mutate({
      cardId: card.id,
      subjectId: "tthcm",
      slot: slotOfCard(card),
      starred,
    });
  }

  // Restore where the user left off (tab, filters, card position, the
  // answer they had picked, and the session correct/wrong tally).
  useEffect(() => {
    if (hydrated) return;
    if (savedQuery.isError) {
      setHydrated(true);
      return;
    }
    const saved = savedQuery.data?.study;
    if (!savedQuery.data) return;
    if (saved) {
      lastFilterKey.current = `${saved.chapter}|${saved.source}|${saved.statusFilter}|${saved.search}|${saved.shuffleOn}|${saved.shuffleSeed}`;
      skipIndexReset.current = saved.index !== 0;
      setSubjectId(saved.subjectId);
      setMode(saved.mode);
      setChapter(saved.chapter);
      setSource(saved.source);
      setStatusFilter(saved.statusFilter);
      setSearch(saved.search);
      setShuffleOn(saved.shuffleOn);
      setShuffleSeed(saved.shuffleSeed);
      setIndex(saved.index);
      setSelected(saved.selected);
      setRevealed(saved.revealed);
      setSessionResults(saved.sessionResults);
      setStatsBackfilled(saved.statsBackfilled);
    }
    setHydrated(true);
  }, [hydrated, savedQuery.data, savedQuery.isError]);

  // Save study state (debounced) so leaving and coming back resumes here.
  useEffect(() => {
    if (!hydrated) return;
    const state: NonNullable<SavedState["study"]> = {
      subjectId,
      mode,
      chapter,
      source,
      statusFilter,
      search,
      shuffleOn,
      shuffleSeed,
      index,
      selected,
      revealed,
      sessionResults,
      statsBackfilled,
    };
    const id = window.setTimeout(() => {
      queryClient.setQueryData<SavedState>(["savedState"], (prev) =>
        prev ? { ...prev, study: state } : prev,
      );
      saveStudyMutation.mutate(state);
    }, 400);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hydrated,
    subjectId,
    mode,
    chapter,
    source,
    statusFilter,
    search,
    shuffleOn,
    shuffleSeed,
    index,
    selected,
    revealed,
    sessionResults,
    statsBackfilled,
  ]);

  // One-time backfill: answers from before per-question history existed
  // (the saved session tally) become the first history rows.
  useEffect(() => {
    if (!hydrated || statsBackfilled || statsQuery.isPending) return;
    const entries = Object.entries(sessionResults);
    // Server-side marker makes this idempotent even if the app closes
    // before the client flag below is saved.
    void api
      .backfillAnswerStats({
        items: entries.map(([cardId, result]) => ({
          cardId,
          slot: "deck" as const,
          picked: null,
          correct: result === "correct",
        })),
      })
      .then(() =>
        queryClient.invalidateQueries({ queryKey: ["answerStats"] }),
      )
      .catch(() => setSaveStateError(true));
    setStatsBackfilled(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, statsBackfilled, statsQuery.isPending]);

  function pickStudyAnswer(letter: string) {
    if (!card || selected !== null) return;
    setSelected(letter);
    const correct = card.correct.includes(letter);
    setSessionResults((prev) => ({
      ...prev,
      [card.id]: correct ? "correct" : "wrong",
    }));
    recordAnswersMutation.mutate([
      { cardId: card.id, slot: "deck", picked: letter, correct },
    ]);
  }

  const sessionCorrect = Object.values(sessionResults).filter(
    (v) => v === "correct",
  ).length;
  const sessionWrong = Object.values(sessionResults).filter(
    (v) => v === "wrong",
  ).length;
  const sessionAnswered = sessionCorrect + sessionWrong;

  // Keyboard: ←/→ to move, A–D / 1–4 to answer (desktop convenience).
  useEffect(() => {
    if (mode !== "study") return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === "ArrowRight") {
        setIndex((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
      } else if (e.key === "ArrowLeft") {
        setIndex((i) => Math.max(i - 1, 0));
      } else if (card && selected === null && card.options.length > 0) {
        const k = e.key.toUpperCase();
        const opt =
          card.options.find((o) => o.letter === k) ??
          card.options[Number.parseInt(k, 10) - 1];
        if (opt) pickStudyAnswer(opt.letter);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filtered.length, mode, card, selected]);

  const overall = useMemo(
    () => ({
      total: allCards.length,
      known: countBy(allCards, (c) => c.status === "known"),
      unknown: countBy(allCards, (c) => c.status === "unknown"),
      fresh: countBy(allCards, (c) => c.status === "new"),
    }),
    [allCards],
  );
  const inFilter = useMemo(
    () => ({
      total: filtered.length,
      known: countBy(filtered, (c) => c.status === "known"),
      unknown: countBy(filtered, (c) => c.status === "unknown"),
      fresh: countBy(filtered, (c) => c.status === "new"),
    }),
    [filtered],
  );
  const chapterCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const c of allCards) counts[c.chapter] = (counts[c.chapter] ?? 0) + 1;
    return counts;
  }, [allCards]);
  const sourceCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of allCards) counts[c.source] = (counts[c.source] ?? 0) + 1;
    return counts;
  }, [allCards]);

  const isLoading =
    savedQuery.isPending ||
    deckQuery.isPending ||
    (deckQuery.data?.cards.length === 0 && seedMutation.isPending) ||
    (deckQuery.data?.cards.length === 0 && !seedStarted.current);

  const tthcmChapters = [1, 2, 3, 4, 5, 6].map((ch) => ({
    chapter: ch,
    total: chapterCounts[ch] ?? 0,
    known: countBy(
      allCards,
      (c) => c.chapter === ch && c.status === "known",
    ),
  }));
  const subjectPicker = (
    <div className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--surface)]/95 shadow-sm backdrop-blur">
     <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <button
        type="button"
        onClick={() => setView("home")}
        className="font-display text-lg font-extrabold text-[var(--accent)]"
        aria-label="Về trang danh sách bài tập"
      >
        Ôn trắc nghiệm
      </button>
      <div
        className="flex flex-wrap gap-1.5"
        role="group"
        aria-label="Chọn môn học"
      >
        {(subjects.length > 0 ? subjects : [currentSubject]).map((sub) => (
          <button
            key={sub.id}
            type="button"
            aria-pressed={subjectId === sub.id}
            aria-label={`Môn ${sub.name}${sub.cardCount === 0 && sub.extraSets.length === 0 ? ", chưa có dữ liệu" : `, ${sub.cardCount + sub.extraSets.reduce((n, x) => n + x.count, 0)} câu`}`}
            onClick={() => openSubject(sub.id)}
            className={`rounded-full border px-3.5 py-2 font-display text-[15px] font-bold ${
              subjectId === sub.id
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            }`}
          >
            {sub.shortName}
            <span className="font-semibold opacity-80">
              {" "}
              ·{" "}
              {sub.cardCount === 0 && sub.extraSets.length === 0
                ? "chưa có dữ liệu"
                : `${sub.cardCount + sub.extraSets.reduce((n, x) => n + x.count, 0)} câu`}
            </span>
          </button>
        ))}
        <button
          type="button"
          aria-expanded={showAddSubject}
          onClick={() => setShowAddSubject((v) => !v)}
          className="rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 font-display text-[15px] font-bold text-[var(--dim)]"
        >
          + Thêm môn
        </button>
      </div>
      {showAddSubject && (
        <form
          className="mt-3 w-full max-w-md space-y-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (newSubjectName.trim() && newSubjectShort.trim()) {
              createSubjectMutation.mutate();
            } else {
              setActionError("Nhập đủ tên môn và tên viết tắt rồi thêm.");
            }
          }}
        >
          <p className="font-display text-base font-bold text-[var(--text)]">
            Thêm môn mới
          </p>
          <label htmlFor="new-subject-name" className="block text-sm font-semibold text-[var(--text)]">
            Tên môn
          </label>
          <input
            id="new-subject-name"
            value={newSubjectName}
            onChange={(e) => setNewSubjectName(e.target.value)}
                        placeholder="Ví dụ: Chủ nghĩa xã hội khoa học"
            className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
          />
          <label htmlFor="new-subject-short" className="block text-sm font-semibold text-[var(--text)]">
            Tên viết tắt
          </label>
          <input
            id="new-subject-short"
            value={newSubjectShort}
            onChange={(e) => setNewSubjectShort(e.target.value)}
                        placeholder="Ví dụ: CNXHKH"
            className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
          />
          <button
            type="submit"
            disabled={createSubjectMutation.isPending}
            className="w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-display font-semibold text-[var(--on-accent)] disabled:opacity-40"
          >
            Thêm môn, rồi nạp câu hỏi
          </button>
        </form>
      )}
      {view === "app" && (
        <button
          type="button"
          onClick={() => setView("home")}
          className="mt-2 px-1 text-sm font-semibold text-[var(--accent)] underline decoration-dotted underline-offset-4"
        >
          ← Danh sách bài tập {currentSubject.shortName}
        </button>
      )}
     </div>
    </div>
  );

  const modeTabs = (
    <div
      className="grid grid-cols-4 gap-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-1"
      role="group"
      aria-label="Chế độ học"
    >
      <button
        type="button"
        aria-pressed={mode === "study"}
        onClick={() => setMode("study")}
        className={`rounded-[calc(var(--radius)-4px)] px-1 py-2 font-display text-[15px] font-semibold ${
          mode === "study"
            ? "bg-[var(--accent)] text-[var(--on-accent)]"
            : "text-[var(--dim)]"
        }`}
      >
        Học
      </button>
      <button
        type="button"
        aria-pressed={mode === "exam"}
        onClick={() => setMode("exam")}
        className={`rounded-[calc(var(--radius)-4px)] px-1 py-2 font-display text-[15px] font-semibold ${
          mode === "exam"
            ? "bg-[var(--accent)] text-[var(--on-accent)]"
            : "text-[var(--dim)]"
        }`}
      >
        Ôn thi{savedQuery.data?.exam && !examTaking ? " · dở" : ""}
      </button>
      <button
        type="button"
        aria-pressed={mode === "review"}
        onClick={() => setMode("review")}
        className={`rounded-[calc(var(--radius)-4px)] px-1 py-2 font-display text-[15px] font-semibold ${
          mode === "review"
            ? "bg-[var(--accent)] text-[var(--on-accent)]"
            : "text-[var(--dim)]"
        }`}
      >
        Ôn lại{wrongCount > 0 ? ` · ${wrongCount} sai` : ""}
      </button>
      <button
        type="button"
        aria-pressed={mode === "timer"}
        onClick={() => setMode("timer")}
        className={`rounded-[calc(var(--radius)-4px)] px-1 py-2 font-display text-[15px] font-semibold ${
          mode === "timer"
            ? "bg-[var(--accent)] text-[var(--on-accent)]"
            : "text-[var(--dim)]"
        }`}
      >
        Bấm giờ
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] font-[system-ui]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      {!examTaking && !reviewActive && subjectPicker}
      {view === "home" && (
        <main
          key={`home-${subjectId}`}
          className="mx-auto w-full max-w-6xl px-4 pb-12"
        >
          <SubjectHeader subject={currentSubject} search={homeSearch} onSearch={setHomeSearch} />
          {subjectId === "tthcm" ? (
            <>
              <ChapterCards
                subjectName={currentSubject.name}
                search={homeSearch}
                chapters={tthcmChapters}
                onStudy={(ch) => {
                  setChapter(ch);
                  setMode("study");
                  setView("app");
                }}
                onExam={(ch) => enterExam("deck", ch)}
              />
              <SetCards
                subjectName={currentSubject.name}
                search={homeSearch}
                sets={[
                  {
                    label: "524 thẻ chương 1–6",
                    count: overall.total,
                    hint: "Flashcard Moodle + Drive cô cho + đề minh họa, chấm đúng/sai ngay", minutes: 60,
                  },
                  {
                    label: "Bộ 87 câu tài liệu khoa",
                    count: facultyQuery.data?.meta.total ?? 87,
                    hint: "Ôn thi kiểu Moodle, đáp án suy từ giáo trình", minutes: 60,
                  },
                  {
                    label: "Đề thi UTEx 27/12",
                    count: exam40Query.data?.meta.total ?? 40,
                    hint: "40 câu nguyên thứ tự bài thi thật", minutes: 50,
                  },
                  {
                    label: "Đề chế mới 31/12",
                    count: deche40Query.data?.meta.total ?? 40,
                    hint: "40 câu chương 1–6 kèm giải thích", minutes: 50,
                  },
                ]}
                onOpen={(label) => {
                  if (label.startsWith("524")) {
                    setChapter(0);
                    setMode("study");
                    setView("app");
                  } else if (label.startsWith("Bộ 87")) {
                    enterExam("faculty87");
                  } else if (label.startsWith("Đề thi")) {
                    enterExam("exam40");
                  } else {
                    enterExam("deche40");
                  }
                }}
              />
              <div className="mt-6 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMode("review");
                    setView("app");
                  }}
                  className="rounded-[var(--radius)] border border-[var(--accent)] px-4 py-2.5 font-display font-semibold text-[var(--accent)]"
                >
                  Ôn lại đúng/sai{wrongCount > 0 ? ` · ${wrongCount} câu sai` : ""}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("timer");
                    setView("app");
                  }}
                  className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-display font-semibold text-[var(--text)]"
                >
                  Bấm giờ
                </button>
              </div>
            </>
          ) : subjectDeckQuery.isPending ? (
            <p className="py-14 text-center text-[var(--dim)]">
              Đang tải môn {currentSubject.shortName}…
            </p>
          ) : (subjectDeckQuery.data?.cards.length ?? 0) === 0 ? (
            <EmptySubject
              subject={currentSubject}
              onImport={() => enterGeneric("import")}
            />
          ) : (
            <>
              <ChapterCards
                subjectName={currentSubject.name}
                search={homeSearch}
                chapters={subjectDeckQuery.data?.chapters ?? []}
                onStudy={(ch) => enterGeneric("study", ch)}
                onExam={(ch) => enterGeneric("quiz", ch)}
              />
              <SetCards
                subjectName={currentSubject.name}
                search={homeSearch}
                sets={(subjectDeckQuery.data?.sources ?? []).map(
                  (sourceName) => ({
                    label: sourceName,
                    count: (subjectDeckQuery.data?.cards ?? []).filter(
                      (c) => c.source === sourceName,
                    ).length,
                    hint: "Học flashcard + trắc nghiệm chấm điểm",
                  }),
                )}
                onOpen={() => enterGeneric("study")}
              />
              <div className="mt-6 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => enterGeneric("piles")}
                  className="rounded-[var(--radius)] border border-[var(--accent)] px-4 py-2.5 font-display font-semibold text-[var(--accent)]"
                >
                  Đống đúng/sai
                  {currentSubject.wrongCount > 0
                    ? ` · ${currentSubject.wrongCount} câu sai`
                    : ""}
                </button>
                <button
                  type="button"
                  onClick={() => enterGeneric("import")}
                  className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-display font-semibold text-[var(--text)]"
                >
                  Nạp thêm câu hỏi
                </button>
              </div>
            </>
          )}
        </main>
      )}
      {view === "app" && subjectId !== "tthcm" && (
        <GenericSubject
          key={`${subjectId}-${genericKey}`}
          subject={currentSubject}
          cards={subjectDeckQuery.data?.cards ?? []}
          chapters={subjectDeckQuery.data?.chapters ?? []}
          sources={subjectDeckQuery.data?.sources ?? []}
          isLoading={subjectDeckQuery.isPending}
          stats={statsQuery.data?.stats ?? []}
          initialTab={genericTab}
          initialChapter={genericChapter}
          onRecordAnswers={(items) => recordAnswersMutation.mutate(items)}
          onToggleStar={(cardId, starred) =>
            starMutation.mutate({
              cardId,
              subjectId,
              slot: "deck",
              starred,
            })
          }
        />
      )}
      {view === "app" && subjectId === "tthcm" && !examTaking && !reviewActive && (
        <div className="mx-auto w-full max-w-2xl px-4 pt-3">{modeTabs}</div>
      )}
      {view === "app" && subjectId === "tthcm" && mode === "study" && (
        <main key="study" className="mx-auto w-full max-w-2xl px-4 pb-10">
          {/* Progress summary */}
          <section aria-label="Tiến độ học" className="mt-4">
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-display text-lg font-bold text-[var(--text)]">
              Đã thuộc {overall.known}
              <span className="text-[var(--dim)]"> / {overall.total} câu</span>
            </p>
            <button
              type="button"
              onClick={() => {
                if (confirmReset) resetMutation.mutate();
                else setConfirmReset(true);
              }}
              onBlur={() => setConfirmReset(false)}
              className="shrink-0 px-2 text-sm font-medium text-[var(--accent)] underline decoration-dotted underline-offset-4"
            >
              {confirmReset ? "Chạm nữa để xoá hết tiến độ" : "Học lại từ đầu"}
            </button>
          </div>
          <div
            className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-alt)]"
            role="progressbar"
            aria-valuenow={overall.known}
            aria-valuemin={0}
            aria-valuemax={overall.total}
            aria-label="Số câu đã thuộc trên tổng số"
          >
            <div
              className="h-full rounded-full bg-[var(--green)] transition-[width] duration-300"
              style={{
                width:
                  overall.total > 0
                    ? `${(overall.known / overall.total) * 100}%`
                    : "0%",
              }}
            />
          </div>
          <p className="mt-1.5 text-sm text-[var(--dim)]">
            Chưa thuộc: {overall.unknown} · Chưa học: {overall.fresh}
          </p>
          <ScoreTally
            className="mt-3"
            correct={sessionCorrect}
            wrong={sessionWrong}
            rest={
              sessionAnswered
                ? `${Math.round((sessionCorrect / sessionAnswered) * 100)}%`
                : "—"
            }
            restLabel={`Chính xác · đã làm ${sessionAnswered} câu`}
            onCorrect={() => goReviewPile("correct")}
            onWrong={() => goReviewPile("wrong")}
            correctAriaLabel="Coi lại chồng câu đúng riêng ở Ôn lại"
            wrongAriaLabel="Coi lại chồng câu sai riêng ở Ôn lại"
          />
          <div className="mt-1.5">
            <p className="text-[13px] text-[var(--dim)]">
              {saveStateError
                ? "Chưa lưu được chỗ đang học — kiểm tra kết nối."
                : "Đang học dở tự lưu: thoát ra vào lại vẫn ở câu này, số đúng/sai giữ nguyên."}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
            <button
              type="button"
              onClick={() => goReviewPile("wrong")}
              className="px-1 text-[13px] font-semibold text-[var(--accent)] underline decoration-dotted underline-offset-4"
            >
              Coi lại câu sai riêng →
            </button>
            <button
              type="button"
              onClick={() => goReviewPile("correct")}
              className="px-1 text-[13px] font-semibold text-[var(--green)] underline decoration-dotted underline-offset-4"
            >
              Coi lại câu đúng riêng →
            </button>
            {sessionAnswered > 0 && (
              <button
                type="button"
                onClick={() => setSessionResults({})}
                className="shrink-0 px-1 text-[13px] font-medium text-[var(--accent)] underline decoration-dotted underline-offset-4"
              >
                Đếm lại từ đầu
              </button>
            )}
            </div>
          </div>
          <p className="mt-2 border-l-2 border-[var(--accent)] pl-3 text-sm leading-relaxed text-[var(--dim)]">
            Bộ thẻ chỉ gồm câu trắc nghiệm: phần tự luận trong Drive đã bỏ, các
            câu Drive và đề minh họa trùng với bộ ôn tập Moodle đã loại để khỏi
            học hai lần.
          </p>
        </section>

        {/* Filters */}
        <section aria-label="Bộ lọc" className="mt-5 space-y-3">
          <div>
            <label htmlFor="search" className="sr-only">
              Tìm câu hỏi
            </label>
            <input
              id="search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm câu hỏi… (gõ không dấu cũng được)"
              className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
            />
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo chương">
            <FilterChip
              active={chapter === 0}
              onClick={() => setChapter(0)}
              label={`Tất cả (${overall.total})`}
            />
            {[1, 2, 3, 4, 5, 6].map((ch) => (
              <FilterChip
                key={ch}
                active={chapter === ch}
                onClick={() => setChapter(ch)}
                label={`Chương ${ch} (${chapterCounts[ch] ?? 0})`}
              />
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo nguồn">
            <FilterChip
              active={source === "all"}
              onClick={() => setSource("all")}
              label="Mọi nguồn"
            />
            {SOURCES.map((s) => (
              <FilterChip
                key={s}
                active={source === s}
                onClick={() => setSource(s)}
                label={`${s} (${sourceCounts[s] ?? 0})`}
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc theo trạng thái">
            <FilterChip
              active={statusFilter === "all"}
              onClick={() => setStatusFilter("all")}
              label="Mọi trạng thái"
            />
            {(["new", "known", "unknown"] as Status[]).map((s) => (
              <FilterChip
                key={s}
                active={statusFilter === s}
                onClick={() => setStatusFilter(s)}
                label={STATUS_LABEL[s]}
              />
            ))}
            <FilterChip
              active={statusFilter === "wrong"}
              onClick={() => setStatusFilter("wrong")}
              label={`✗ Sai gần nhất (${deckWrongCount})`}
            />
            <FilterChip
              active={statusFilter === "starred"}
              onClick={() => setStatusFilter("starred")}
              label="★ Câu khó"
            />
            <button
              type="button"
              aria-pressed={shuffleOn}
              onClick={() => {
                if (!shuffleOn) setShuffleSeed((n) => n + 1);
                setShuffleOn((v) => !v);
              }}
              className={`ml-auto rounded-full border px-3 py-1.5 text-sm font-medium ${
                shuffleOn
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              }`}
            >
              Trộn thẻ {shuffleOn ? "· Đang bật" : ""}
            </button>
            {shuffleOn && (
              <button
                type="button"
                onClick={() => setShuffleSeed((n) => n + 1)}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium text-[var(--text)]"
              >
                Trộn lại
              </button>
            )}
          </div>
        </section>

        {/* Study area */}
        <section aria-label="Thẻ học" className="mt-5">
          {deckQuery.error ? (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
              <p className="text-[var(--text)]">Tải bộ thẻ chưa được.</p>
              <button
                type="button"
                onClick={() => deckQuery.refetch()}
                className="mt-3 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-medium text-[var(--on-accent)]"
              >
                Thử lại
              </button>
            </div>
          ) : isLoading ? (
            <p className="py-16 text-center text-[var(--dim)]">
              Đang tải bộ thẻ…
            </p>
          ) : !card ? (
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
              <p className="text-[var(--text)]">
                Không có câu nào khớp bộ lọc này.
              </p>
              <button
                type="button"
                onClick={() => {
                  setChapter(0);
                  setSource("all");
                  setStatusFilter("all");
                  setSearch("");
                }}
                className="mt-3 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-medium text-[var(--on-accent)]"
              >
                Xoá bộ lọc
              </button>
            </div>
          ) : (
            <>
              <p className="mb-2 text-center text-sm text-[var(--dim)]">
                Câu {index + 1} / {inFilter.total} · Trong bộ lọc này — đã
                thuộc {inFilter.known}, chưa thuộc {inFilter.unknown}, chưa học{" "}
                {inFilter.fresh}
              </p>

              <div key={card.id} className="card-face-anim">
                {/* One face, instant feedback: pick an option and the
                    right/wrong colors show immediately — no flipping. */}
                <div className="flex min-h-[380px] flex-col rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[0_2px_14px_rgba(28,25,23,0.08)]">
                  <CardHead
                    card={card}
                    stat={statById.get(card.id)}
                    onToggleStar={(starred) => toggleStar(card, starred)}
                  />
                  <div className="flex-1 px-5 pb-4">
                    <QuestionText
                      text={card.question}
                      className="font-display text-[17px] font-semibold leading-relaxed text-[var(--text)]"
                    />
                    {card.options.length > 0 ? (
                      <>
                        <AnswerOptions
                          options={card.options.map((opt) => ({
                            letter: opt.letter,
                            text: opt.text,
                            value: opt.letter,
                          }))}
                          picked={selected}
                          correctValue={card.correct[0] ?? ""}
                          revealed={selected !== null}
                          onPick={pickStudyAnswer}
                        />
                        {selected !== null && (
                          <FeedbackBanner
                            correct={card.correct.includes(selected)}
                            correctLetter={card.correct.join(", ")}
                            note={`Phiên này: đúng ${sessionCorrect} · sai ${sessionWrong}`}
                          />
                        )}
                      </>
                    ) : revealed ? (
                      <div className="mt-4 rounded-[var(--radius)] border border-[var(--green)] bg-[var(--green-soft)] px-4 py-3">
                        <p className="text-sm font-medium text-[var(--dim)]">
                          Đáp án đúng
                        </p>
                        <p className="mt-1 whitespace-pre-wrap font-display text-[17px] font-semibold leading-relaxed text-[var(--text)]">
                          {card.answerText ?? "—"}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-4 text-sm italic text-[var(--dim)]">
                        {card.type === "matching"
                          ? "Câu ghép nối — tự ghép trong đầu rồi bấm xem đáp án."
                          : "Câu điền khuyết — tự nhẩm đáp án rồi bấm xem đáp án."}
                      </p>
                    )}
                    {(selected !== null || revealed) &&
                      card.note.trim() !== "" && (
                        <div className="mt-4 rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-4 py-3">
                          <p className="text-sm font-semibold text-[var(--gold)]">
                            Lưu ý đáp án
                          </p>
                          <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--text)]">
                            {card.note}
                          </p>
                        </div>
                      )}
                    {selected !== null && card.options.length > 0 && (
                      <ExplanationBox
                        key={`${card.id}-${selected}`}
                        cardId={card.id}
                        slot="deck"
                        picked={selected}
                      />
                    )}
                  </div>
                  <div className="border-t border-[var(--border)] px-5 py-3">
                    {card.options.length === 0 && !revealed ? (
                      <button
                        type="button"
                        onClick={() => setRevealed(true)}
                        className="w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-display text-base font-semibold text-[var(--on-accent)]"
                      >
                        Xem đáp án
                      </button>
                    ) : selected === null && !revealed ? (
                      <p className="py-1 text-center text-sm text-[var(--dim)]">
                        Chọn một đáp án — đúng xanh, sai đỏ hiện ngay.
                      </p>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelected(null);
                            setRevealed(false);
                            setSessionResults((prev) => {
                              const next = { ...prev };
                              delete next[card.id];
                              return next;
                            });
                          }}
                          className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)]"
                        >
                          Làm lại câu này
                        </button>
                        {index < filtered.length - 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setIndex((i) =>
                                Math.min(filtered.length - 1, i + 1),
                              )
                            }
                            className="flex-1 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-display text-base font-semibold text-[var(--on-accent)]"
                          >
                            Câu sau →
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Mark + navigate */}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={markMutation.isPending}
                  onClick={() =>
                    markMutation.mutate({ cardId: card.id, status: "known" })
                  }
                  className={`rounded-[var(--radius)] px-4 py-3 font-display text-base font-semibold ${
                    card.status === "known"
                      ? "bg-[var(--green)] text-white"
                      : "border border-[var(--green)] text-[var(--green)]"
                  }`}
                >
                  ✓ Đã thuộc
                </button>
                <button
                  type="button"
                  disabled={markMutation.isPending}
                  onClick={() =>
                    markMutation.mutate({ cardId: card.id, status: "unknown" })
                  }
                  className={`rounded-[var(--radius)] px-4 py-3 font-display text-base font-semibold ${
                    card.status === "unknown"
                      ? "bg-[var(--gold)] text-white"
                      : "border border-[var(--gold)] text-[var(--gold)]"
                  }`}
                >
                  ✗ Chưa thuộc
                </button>
              </div>
              {card.status !== "new" && (
                <button
                  type="button"
                  disabled={markMutation.isPending}
                  onClick={() =>
                    markMutation.mutate({ cardId: card.id, status: "new" })
                  }
                  className="mt-1 w-full px-2 py-1 text-sm text-[var(--dim)] underline decoration-dotted underline-offset-4"
                >
                  Bỏ đánh dấu (về “chưa học”)
                </button>
              )}
              {actionError && (
                <p role="alert" className="mt-2 text-center text-sm text-[var(--accent)]">
                  {actionError}
                </p>
              )}
              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={index === 0}
                  onClick={() => setIndex((i) => Math.max(0, i - 1))}
                  className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)] disabled:opacity-40"
                >
                  ← Câu trước
                </button>
                <button
                  type="button"
                  disabled={index >= filtered.length - 1}
                  onClick={() =>
                    setIndex((i) => Math.min(filtered.length - 1, i + 1))
                  }
                  className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)] disabled:opacity-40"
                >
                  Câu sau →
                </button>
              </div>
            </>
          )}
        </section>

          {deckQuery.data && (
            <details className="mt-8 text-sm text-[var(--dim)]">
              <summary className="cursor-pointer font-medium">
                Bộ thẻ này gồm những gì?
              </summary>
              <p className="mt-2 leading-relaxed">{deckQuery.data.meta.notes}</p>
            </details>
          )}
        </main>
      )}
      {view === "app" && subjectId === "tthcm" && mode === "exam" && (
        <ExamMode
          key={`exam-${examKey}`}
          initialSlot={examInitialSlot}
          initialChapter={examInitialChapter}
          cards={allCards}
          facultyCards={facultyQuery.data?.cards ?? []}
          exam40Cards={exam40Query.data?.cards ?? []}
          deche40Cards={deche40Query.data?.cards ?? []}
          isLoading={
            isLoading ||
            facultyQuery.isPending ||
            exam40Query.isPending ||
            deche40Query.isPending ||
            savedQuery.isPending
          }
          savedExam={savedQuery.data?.exam ?? null}
          onExamStateChange={(state) =>
            queryClient.setQueryData<SavedState>(["savedState"], (prev) =>
              prev ? { ...prev, exam: state } : prev,
            )
          }
          onTakingChange={setExamTaking}
          onRecordAnswers={(items) => recordAnswersMutation.mutate(items)}
          onGoReview={goReviewPile}
        />
      )}
      {view === "app" && subjectId === "tthcm" && mode === "review" && (
        <ReviewMode
          key={`review-${reviewGroup}`}
          initialGroup={reviewGroup}
          cards={allCards}
          facultyCards={facultyQuery.data?.cards ?? []}
          exam40Cards={exam40Query.data?.cards ?? []}
          deche40Cards={deche40Query.data?.cards ?? []}
          stats={(statsQuery.data?.stats ?? []).filter(
            (stat) => stat.subjectId === "tthcm",
          )}
          isLoading={
            isLoading ||
            facultyQuery.isPending ||
            exam40Query.isPending ||
            deche40Query.isPending ||
            savedQuery.isPending ||
            statsQuery.isPending
          }
          savedReview={savedQuery.data?.review ?? null}
          onSaveReview={(state) => {
            queryClient.setQueryData<SavedState>(["savedState"], (prev) =>
              prev ? { ...prev, review: state } : prev,
            );
            saveReviewMutation.mutate(state);
          }}
          onRecordAnswers={(items) => recordAnswersMutation.mutate(items)}
          onResetStats={() => resetStatsMutation.mutate()}
          onRoundActiveChange={setReviewActive}
        />
      )}
      <div
        className={
          view === "app" && subjectId === "tthcm" && mode === "timer"
            ? undefined
            : "hidden"
        }
      >
        <TimerMode
          savedTimer={savedQuery.data?.timer ?? null}
          savedLoaded={savedQuery.data !== undefined || savedQuery.isError}
          onSaveTimer={(state) => {
            queryClient.setQueryData<SavedState>(["savedState"], (prev) =>
              prev ? { ...prev, timer: state } : prev,
            );
            saveTimerMutation.mutate(state);
          }}
        />
      </div>
    </div>
  );
}

function FilterChip({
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

function CardHead({
  card,
  stat,
  onToggleStar,
}: {
  card: Card;
  stat: AnswerStat | undefined;
  onToggleStar: (starred: boolean) => void;
}) {
  const attempted =
    stat !== undefined && stat.correctCount + stat.wrongCount > 0;
  const mastery = !attempted
    ? null
    : stat.correctStreak >= 2
      ? { text: "Đã vững", cls: "bg-[var(--green-soft)] text-[var(--green)]" }
      : stat.lastResult === "wrong"
        ? {
            text: "✗ Sai gần nhất",
            cls: "bg-[var(--accent-soft)] text-[var(--accent)]",
          }
        : {
            text: "Đang học",
            cls: "bg-[var(--gold-soft)] text-[var(--gold)]",
          };
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-5 pb-2 pt-4 text-[13px]">
      <span className="font-display font-bold uppercase tracking-wide text-[var(--accent)]">
        Chương {card.chapter}
      </span>
      <span aria-hidden="true" className="text-[var(--border)]">|</span>
      <span className="text-[var(--dim)]">{card.source}</span>
      <span aria-hidden="true" className="text-[var(--border)]">|</span>
      <span className="text-[var(--dim)]">{TYPE_LABEL[card.type]}</span>
      {attempted && (
        <span className="text-[var(--dim)]">
          đúng {stat.correctCount} · sai {stat.wrongCount} lần
        </span>
      )}
      <span className="ml-auto flex items-center gap-1.5">
        {mastery && (
          <span
            className={`rounded-full px-2 py-0.5 font-display font-bold ${mastery.cls}`}
          >
            {mastery.text}
          </span>
        )}
        <span
          className={`rounded-full px-2 py-0.5 font-medium ${
            card.status === "known"
              ? "bg-[var(--green-soft)] text-[var(--green)]"
              : card.status === "unknown"
                ? "bg-[var(--gold-soft)] text-[var(--gold)]"
                : "bg-[var(--surface-alt)] text-[var(--dim)]"
          }`}
        >
          {STATUS_LABEL[card.status]}
        </span>
        <button
          type="button"
          aria-pressed={stat?.starred ?? false}
          aria-label={
            stat?.starred
              ? "Bỏ đánh dấu sao câu này"
              : "Đánh dấu sao câu khó này"
          }
          onClick={() => onToggleStar(!(stat?.starred ?? false))}
          className={`rounded-full border px-2.5 py-1 text-sm font-bold ${
            stat?.starred
              ? "border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]"
              : "border-[var(--border)] text-[var(--dim)]"
          }`}
        >
          ★
        </button>
      </span>
    </div>
  );
}
