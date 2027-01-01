// Local-only API layer for the standalone web build.
//
// The Muse space version talks to server actions + SQLite. This build runs
// entirely in the browser: progress/stats/imports live in localStorage, and
// question data is loaded at runtime from `private-data/*.json` next to the
// page. Those data files are git-ignored and never part of the public repo;
// without them the app starts with empty subjects and the import screen.

export type Slot = "deck" | "faculty87" | "exam40" | "deche40";
export type CardStatus = "new" | "known" | "unknown";

export interface Card {
  id: string;
  chapter: number;
  source: string;
  type: "mcq" | "true_false" | "fill" | "matching";
  question: string;
  options: { letter: string; text: string }[];
  correct: string[];
  answerText: string | null;
  note: string;
  status: CardStatus;
}

interface StoredCard extends Omit<Card, "status"> {
  subjectId: string;
}

export interface SubjectInfo {
  id: string;
  name: string;
  shortName: string;
  description: string;
  builtin: boolean;
  cardCount: number;
  chapterCount: number;
  knownCount: number;
  wrongCount: number;
  correctCount: number;
  extraSets: { label: string; count: number }[];
}

export interface AnswerStat {
  cardId: string;
  subjectId: string;
  slot: Slot;
  correctCount: number;
  wrongCount: number;
  correctStreak: number;
  lastResult: "correct" | "wrong" | null;
  lastPicked: string | null;
  starred: boolean;
  lastAt: number | null;
}

const LS = "ontap-da-mon:v1:";
function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(LS + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(LS + key);
    else localStorage.setItem(LS + key, JSON.stringify(value));
  } catch {
    // Storage full/blocked: studying still works for this session.
  }
}

const BUILTIN_SUBJECTS = [
  {
    id: "tthcm",
    name: "Tư tưởng Hồ Chí Minh",
    shortName: "TTHCM",
    description:
      "Ôn theo chương: flashcard chấm đúng/sai ngay, trắc nghiệm chấm điểm, đống đúng/sai, tiến độ theo chương.",
  },
  {
    id: "lsd",
    name: "Lịch sử Đảng Cộng sản Việt Nam",
    shortName: "LSĐ",
    description:
      "Ôn theo chương khi có đề cương Lịch sử Đảng: flashcard chấm đúng/sai ngay, trắc nghiệm chấm điểm, đống đúng/sai.",
  },
  {
    id: "ktct",
    name: "Kinh tế chính trị Mác – Lênin",
    shortName: "KTCT",
    description:
      "Ôn theo chương khi có đề cương Kinh tế chính trị: flashcard chấm đúng/sai ngay, trắc nghiệm chấm điểm, đống đúng/sai.",
  },
];

interface CustomSubject {
  id: string;
  name: string;
  shortName: string;
  description: string;
}

// --- Private question data (runtime files, not in git) ---------------------

interface DeckFile {
  meta?: { total?: number; notes?: string };
  cards: Array<{
    id: string;
    chapter: number;
    source: string;
    type: Card["type"];
    question: string;
    options?: { letter: string; text: string }[];
    correct?: string[];
    answer_text?: string | null;
    note?: string;
  }>;
}
interface FacultyFile {
  note?: string;
  total?: number;
  sure?: number;
  uncertain?: number;
  uncertain_numbers?: number[];
  items: Array<{
    number: number;
    chapter: number;
    question: string;
    options: Record<string, string>;
    correct: string;
    confidence: "sure" | "uncertain";
    uncertain_reason: string;
    source: string;
  }>;
}
interface ExamFile {
  note?: string;
  total?: number;
  items: Array<{
    number: number;
    chapter: number;
    question: string;
    options: Record<string, string>;
    correct: string;
    note: string;
  }>;
}

async function fetchPrivate<T>(name: string): Promise<T | null> {
  try {
    const res = await fetch(`./private-data/${name}`, { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as T;
    return data;
  } catch {
    return null;
  }
}

let deckPromise: Promise<DeckFile | null> | null = null;
let facultyPromise: Promise<FacultyFile | null> | null = null;
let examPromise: Promise<ExamFile | null> | null = null;
let dechePromise: Promise<ExamFile | null> | null = null;

function deckFile(): Promise<DeckFile | null> {
  deckPromise ??= fetchPrivate<DeckFile>("deck-data.json").then((d) =>
    d && Array.isArray(d.cards) ? d : null,
  );
  return deckPromise;
}
function facultyFile(): Promise<FacultyFile | null> {
  facultyPromise ??= fetchPrivate<FacultyFile>("faculty87-data.json").then(
    (d) => (d && Array.isArray(d.items) ? d : null),
  );
  return facultyPromise;
}
function examFile(): Promise<ExamFile | null> {
  examPromise ??= fetchPrivate<ExamFile>("exam40-data.json").then((d) =>
    d && Array.isArray(d.items) ? d : null,
  );
  return examPromise;
}
function decheFile(): Promise<ExamFile | null> {
  dechePromise ??= fetchPrivate<ExamFile>("deche40-data.json").then((d) =>
    d && Array.isArray(d.items) ? d : null,
  );
  return dechePromise;
}

function progressMap(): Record<string, CardStatus> {
  return load<Record<string, CardStatus>>("progress", {});
}
function withStatus(card: Omit<Card, "status">): Card {
  return { ...card, status: progressMap()[card.id] ?? "new" };
}
function importedCards(): StoredCard[] {
  return load<StoredCard[]>("importedCards", []);
}
async function tthcmCards(): Promise<Omit<Card, "status">[]> {
  const deck = await deckFile();
  const base = (deck?.cards ?? []).map((c) => ({
    id: c.id,
    chapter: c.chapter,
    source: c.source,
    type: c.type,
    question: c.question,
    options: c.options ?? [],
    correct: c.correct ?? [],
    answerText: c.answer_text ?? null,
    note: c.note ?? "",
  }));
  const extra = importedCards()
    .filter((c) => c.subjectId === "tthcm")
    .map(({ subjectId: _subjectId, ...rest }) => rest);
  return [...base, ...extra];
}
function optionsOf(options: Record<string, string>) {
  return ["A", "B", "C", "D", "E"]
    .filter((letter) => options[letter] !== undefined)
    .map((letter) => ({ letter, text: options[letter] ?? "" }));
}
function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "mon-hoc";
}

interface AnswerItem {
  cardId: string;
  subjectId?: string;
  slot: Slot;
  picked: string | null;
  correct: boolean;
}
function recordAnswersInternal(items: AnswerItem[]): void {
  const stats = load<Record<string, AnswerStat>>("answerStats", {});
  for (const item of items) {
    const prev: AnswerStat = stats[item.cardId] ?? {
      cardId: item.cardId,
      subjectId: item.subjectId ?? "tthcm",
      slot: item.slot,
      correctCount: 0,
      wrongCount: 0,
      correctStreak: 0,
      lastResult: null,
      lastPicked: null,
      starred: false,
      lastAt: null,
    };
    if (item.correct) {
      prev.correctCount += 1;
      prev.correctStreak += 1;
      prev.lastResult = "correct";
    } else {
      prev.wrongCount += 1;
      prev.correctStreak = 0;
      prev.lastResult = "wrong";
    }
    prev.lastPicked = item.picked;
    prev.slot = item.slot;
    if (item.subjectId) prev.subjectId = item.subjectId;
    prev.lastAt = Date.now();
    stats[item.cardId] = prev;
  }
  save("answerStats", stats);
}


// Saved in-progress state shapes (owned by the UI, stored verbatim).
export interface StudyState {
  subjectId: string;
  mode: "study" | "exam" | "review" | "timer";
  chapter: number;
  source: string;
  statusFilter: "all" | "new" | "known" | "unknown" | "wrong" | "starred";
  search: string;
  shuffleOn: boolean;
  shuffleSeed: number;
  index: number;
  selected: string | null;
  revealed: boolean;
  sessionResults: Record<string, "correct" | "wrong">;
  statsBackfilled: boolean;
}
export interface ExamState {
  slot: Slot;
  phase: "taking" | "result";
  exitedToSetup: boolean;
  instant: boolean;
  scopeLabel: string;
  limitSec: number | null;
  elapsedSec: number;
  index: number;
  questions: Array<{ cardId: string; optionOrder: string[] }>;
  answers: Array<string | null>;
  flagged: boolean[];
  timedOut: boolean;
  finalDuration: number;
  marked: boolean;
  recorded: boolean;
  statsRecorded: boolean;
}
export interface TimerState {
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
export interface ReviewState {
  kind: "smart" | "wrong" | "due" | "correct" | "starred" | "single";
  label: string;
  queue: Array<{ cardId: string; optionOrder: string[]; needs: number }>;
  totalUnique: number;
  masteredCount: number;
  correctPicks: number;
  wrongPicks: number;
  currentPicked: string | null;
  finished: boolean;
}

export const api = {
  async seedDeck(_args: Record<string, never>) {
    const cards = await tthcmCards();
    return { inserted: 0, total: cards.length };
  },

  async getDeck(_args: Record<string, never>) {
    const deck = await deckFile();
    const cards = (await tthcmCards()).map(withStatus);
    const byChapter: Record<string, number> = {};
    const bySource: Record<string, number> = {};
    for (const c of cards) {
      byChapter[String(c.chapter)] = (byChapter[String(c.chapter)] ?? 0) + 1;
      bySource[c.source] = (bySource[c.source] ?? 0) + 1;
    }
    return {
      meta: {
        total: cards.length,
        byChapter,
        bySource,
        notes:
          deck?.meta?.notes ??
          "Chưa có dữ liệu câu hỏi local. Đặt file dữ liệu vào public/private-data/ (xem README) hoặc nạp câu hỏi trong từng môn.",
      },
      cards,
    };
  },

  async getSubjects(_args: Record<string, never>) {
    const custom = load<CustomSubject[]>("subjects", []);
    const all = [
      ...BUILTIN_SUBJECTS.map((s) => ({ ...s, builtin: true })),
      ...custom.map((s) => ({ ...s, builtin: false })),
    ];
    const progress = progressMap();
    const stats = Object.values(load<Record<string, AnswerStat>>("answerStats", {}));
    const imported = importedCards();
    const tthcm = await tthcmCards();
    const [faculty, exam, deche] = await Promise.all([
      facultyFile(),
      examFile(),
      decheFile(),
    ]);
    const subjects: SubjectInfo[] = all.map((subject) => {
      const cards =
        subject.id === "tthcm"
          ? tthcm
          : imported.filter((c) => c.subjectId === subject.id);
      const subStats = stats.filter((r) => r.subjectId === subject.id);
      const extraSets =
        subject.id === "tthcm"
          ? [
              ...(faculty?.items.length
                ? [{ label: "Bộ 87 câu tài liệu khoa", count: faculty.items.length }]
                : []),
              ...(exam?.items.length
                ? [{ label: "Đề thi UTEx 27/12", count: exam.items.length }]
                : []),
              ...(deche?.items.length
                ? [{ label: "Đề chế mới 31/12", count: deche.items.length }]
                : []),
            ]
          : [];
      return {
        id: subject.id,
        name: subject.name,
        shortName: subject.shortName,
        description: subject.description,
        builtin: subject.builtin,
        cardCount: cards.length,
        chapterCount: new Set(cards.map((c) => c.chapter)).size,
        knownCount: cards.filter((c) => progress[c.id] === "known").length,
        wrongCount: subStats.filter((r) => r.lastResult === "wrong").length,
        correctCount: subStats.filter((r) => r.lastResult === "correct").length,
        extraSets,
      };
    });
    return { subjects };
  },

  async createSubject(args: {
    name: string;
    shortName: string;
    description?: string;
  }) {
    const custom = load<CustomSubject[]>("subjects", []);
    const taken = new Set([
      ...BUILTIN_SUBJECTS.map((s) => s.id),
      ...custom.map((s) => s.id),
    ]);
    let id = slugify(args.shortName || args.name);
    if (taken.has(id)) {
      let n = 2;
      while (taken.has(`${id}-${n}`)) n += 1;
      id = `${id}-${n}`;
    }
    custom.push({
      id,
      name: args.name,
      shortName: args.shortName,
      description: args.description ?? "",
    });
    save("subjects", custom);
    return { id };
  },

  async getSubjectDeck(args: { subjectId: string }) {
    const rows: Omit<Card, "status">[] =
      args.subjectId === "tthcm"
        ? await tthcmCards()
        : importedCards()
            .filter((c) => c.subjectId === args.subjectId)
            .map(({ subjectId: _subjectId, ...rest }) => rest)
            .sort((a, b) => a.chapter - b.chapter);
    const cards = rows.map(withStatus);
    const chapterMap = new Map<
      number,
      { chapter: number; total: number; known: number; unknown: number; fresh: number }
    >();
    for (const card of cards) {
      const entry =
        chapterMap.get(card.chapter) ??
        { chapter: card.chapter, total: 0, known: 0, unknown: 0, fresh: 0 };
      entry.total += 1;
      if (card.status === "known") entry.known += 1;
      else if (card.status === "unknown") entry.unknown += 1;
      else entry.fresh += 1;
      chapterMap.set(card.chapter, entry);
    }
    return {
      cards,
      chapters: [...chapterMap.values()].sort((a, b) => a.chapter - b.chapter),
      sources: [...new Set(rows.map((r) => r.source))],
    };
  },

  async importQuestions(args: {
    subjectId: string;
    sourceLabel: string;
    questions: Array<{
      chapter: number;
      question: string;
      options: { letter: string; text: string }[];
      correct: string;
      note?: string;
      source?: string;
    }>;
  }) {
    for (const [i, q] of args.questions.entries()) {
      const letters = q.options.map((o) => o.letter.toUpperCase());
      if (new Set(letters).size !== letters.length) {
        throw new Error(`Câu ${i + 1}: các đáp án bị trùng chữ cái.`);
      }
      if (!letters.includes(q.correct.toUpperCase())) {
        throw new Error(
          `Câu ${i + 1}: đáp án đúng "${q.correct}" không nằm trong các lựa chọn.`,
        );
      }
    }
    const stamp = Date.now().toString(36);
    const added: StoredCard[] = args.questions.map((q, i) => ({
      id: `${args.subjectId}-${stamp}-${i}-${Math.floor(Math.random() * 1e9).toString(36)}`,
      subjectId: args.subjectId,
      chapter: q.chapter,
      source: q.source?.trim() ? q.source.trim() : args.sourceLabel,
      type: "mcq",
      question: q.question,
      options: q.options.map((o) => ({
        letter: o.letter.toUpperCase(),
        text: o.text,
      })),
      correct: [q.correct.toUpperCase()],
      answerText: null,
      note: q.note ?? "",
    }));
    save("importedCards", [...importedCards(), ...added]);
    return { inserted: added.length };
  },

  async deleteImportedQuestion(args: { cardId: string }) {
    const cards = importedCards();
    if (!cards.some((c) => c.id === args.cardId)) {
      throw new Error("Không tìm thấy câu hỏi này.");
    }
    save(
      "importedCards",
      cards.filter((c) => c.id !== args.cardId),
    );
    const progress = progressMap();
    delete progress[args.cardId];
    save("progress", progress);
    const stats = load<Record<string, AnswerStat>>("answerStats", {});
    delete stats[args.cardId];
    save("answerStats", stats);
    return { ok: true as const };
  },

  async getFaculty87(_args: Record<string, never>) {
    const faculty = await facultyFile();
    const items = faculty?.items ?? [];
    return {
      meta: {
        total: items.length,
        sure: faculty?.sure ?? items.filter((i) => i.confidence === "sure").length,
        uncertain:
          faculty?.uncertain ??
          items.filter((i) => i.confidence === "uncertain").length,
        uncertainNumbers: faculty?.uncertain_numbers ?? [],
        notes: faculty?.note ?? "Chưa có dữ liệu local cho bộ này.",
      },
      cards: items.map((item) => ({
        ...withStatus({
          id: `khoa87-${item.number}`,
          chapter: item.chapter,
          source: "Tài liệu khoa · 87 câu",
          type: "mcq" as const,
          question: item.question,
          options: optionsOf(item.options).filter((o) => o.letter !== "E"),
          correct: [item.correct],
          answerText: null,
          note: item.confidence === "uncertain" ? item.uncertain_reason : "",
        }),
        facultyNumber: item.number,
        confidence: item.confidence,
        uncertainReason: item.uncertain_reason,
        answerSource: item.source,
      })),
    };
  },

  async getExam40(_args: Record<string, never>) {
    const exam = await examFile();
    const items = exam?.items ?? [];
    return {
      meta: { total: items.length, notes: exam?.note ?? "Chưa có dữ liệu local cho bộ này." },
      cards: items.map((item) => ({
        ...withStatus({
          id: `thi40-${item.number}`,
          chapter: item.chapter,
          source: "Đề thi UTEx 27/12 · 40 câu",
          type: "mcq" as const,
          question: item.question,
          options: optionsOf(item.options),
          correct: [item.correct],
          answerText: null,
          note: item.note,
        }),
        exam40Number: item.number,
      })),
    };
  },

  async getDeche40(_args: Record<string, never>) {
    const deche = await decheFile();
    const items = deche?.items ?? [];
    return {
      meta: { total: items.length, notes: deche?.note ?? "Chưa có dữ liệu local cho bộ này." },
      cards: items.map((item) => ({
        ...withStatus({
          id: `deche40-${item.number}`,
          chapter: item.chapter,
          source: "Đề chế mới 31/12 · 40 câu",
          type: "mcq" as const,
          question: item.question,
          options: optionsOf(item.options).filter((o) => o.letter !== "E"),
          correct: [item.correct],
          answerText: null,
          note: item.note,
        }),
        deche40Number: item.number,
      })),
    };
  },

  async getSavedState(_args: Record<string, never>) {
    return {
      study: load<StudyState | null>("saved:study", null),
      exam: load<ExamState | null>("saved:exam", null),
      timer: load<TimerState | null>("saved:timer", null),
      review: load<ReviewState | null>("saved:review", null),
    };
  },
  async saveStudyState(args: { state: StudyState }) {
    save("saved:study", args.state);
    return { ok: true as const };
  },
  async saveExamState(args: { state: ExamState | null }) {
    save("saved:exam", args.state);
    return { ok: true as const };
  },
  async saveTimerState(args: { state: TimerState }) {
    save("saved:timer", args.state);
    return { ok: true as const };
  },
  async saveReviewState(args: { state: ReviewState | null }) {
    save("saved:review", args.state);
    return { ok: true as const };
  },

  async listAnswerStats(_args: Record<string, never>) {
    return {
      stats: Object.values(load<Record<string, AnswerStat>>("answerStats", {})),
    };
  },
  async recordAnswers(args: { items: AnswerItem[] }) {
    recordAnswersInternal(args.items);
    return { ok: true as const };
  },
  async backfillAnswerStats(args: { items: AnswerItem[] }) {
    if (load<boolean>("statsBackfilled", false)) return { inserted: 0 };
    if (args.items.length > 0) recordAnswersInternal(args.items);
    save("statsBackfilled", true);
    return { inserted: args.items.length };
  },
  async setStarred(args: {
    cardId: string;
    subjectId?: string;
    slot: Slot;
    starred: boolean;
  }) {
    const stats = load<Record<string, AnswerStat>>("answerStats", {});
    const prev: AnswerStat = stats[args.cardId] ?? {
      cardId: args.cardId,
      subjectId: args.subjectId ?? "tthcm",
      slot: args.slot,
      correctCount: 0,
      wrongCount: 0,
      correctStreak: 0,
      lastResult: null,
      lastPicked: null,
      starred: false,
      lastAt: null,
    };
    prev.starred = args.starred;
    stats[args.cardId] = prev;
    save("answerStats", stats);
    return { ok: true as const };
  },
  async resetAnswerStats(_args: Record<string, never>) {
    save("answerStats", {});
    return { ok: true as const };
  },

  async setCardStatus(args: { cardId: string; status: CardStatus }) {
    const progress = progressMap();
    if (args.status === "new") delete progress[args.cardId];
    else progress[args.cardId] = args.status;
    save("progress", progress);
    return { ok: true as const };
  },
  async setCardStatuses(args: {
    items: Array<{ cardId: string; status: "known" | "unknown" }>;
  }) {
    const progress = progressMap();
    for (const item of args.items) progress[item.cardId] = item.status;
    save("progress", progress);
    return { ok: true as const };
  },

  async recordExamAttempt(args: {
    subjectId?: string;
    scopeLabel: string;
    total: number;
    correct: number;
    durationSec: number;
  }) {
    const attempts = load<
      Array<{
        id: number;
        takenAt: number;
        subjectId: string;
        scopeLabel: string;
        total: number;
        correct: number;
        durationSec: number;
      }>
    >("examAttempts", []);
    const now = Date.now();
    attempts.push({
      id: now,
      takenAt: now,
      subjectId: args.subjectId ?? "tthcm",
      scopeLabel: args.scopeLabel,
      total: args.total,
      correct: Math.min(args.correct, args.total),
      durationSec: args.durationSec,
    });
    save("examAttempts", attempts.slice(-100));
    return { ok: true as const };
  },
  async listExamAttempts(_args: Record<string, never>) {
    const attempts = load<
      Array<{
        id: number;
        takenAt: number;
        scopeLabel: string;
        total: number;
        correct: number;
        durationSec: number;
      }>
    >("examAttempts", []);
    return { attempts: [...attempts].reverse().slice(0, 20) };
  },

  // No AI inference in the standalone build: explain from the card's own
  // verified note only, and say so plainly when there is no note.
  async explainAnswer(args: {
    cardId: string;
    slot: Slot;
    picked: string | null;
  }) {
    const pools: Array<Omit<Card, "status">[]> = [
      await tthcmCards(),
      (await api.getFaculty87({})).cards,
      (await api.getExam40({})).cards,
      (await api.getDeche40({})).cards,
      importedCards(),
    ];
    const card = pools.flat().find((c) => c.id === args.cardId);
    if (!card || card.correct.length !== 1) {
      throw new Error("Không tìm thấy câu hỏi này để giải thích.");
    }
    const correctLetter = card.correct[0] ?? "";
    const correctText =
      card.options.find((o) => o.letter === correctLetter)?.text ?? "";
    const pickedCorrect = args.picked !== null && args.picked === correctLetter;
    return {
      correctReason: card.note.trim()
        ? card.note.trim()
        : `Đáp án đúng là ${correctLetter}. ${correctText} (Bản web local không có AI giải thích; chỉ hiện ghi chú đã lưu kèm câu hỏi nếu có.)`,
      pickedReason: pickedCorrect
        ? "Bạn chọn đúng đáp án này."
        : args.picked
          ? `Bạn chọn ${args.picked}, đáp án đúng là ${correctLetter}.`
          : `Bạn bỏ trống câu này, đáp án đúng là ${correctLetter}.`,
      tip: "",
      pickedCorrect,
      cached: false,
    };
  },

  async resetProgress(_args: Record<string, never>) {
    save("progress", {});
    return { ok: true as const };
  },
};

export type Api = typeof api;
export type ApiResponse<
  TApi,
  TName extends keyof TApi,
> = TApi[TName] extends (...args: never[]) => Promise<infer R> ? R : never;
export type ApiRequest<TApi, TName extends keyof TApi> =
  TApi[TName] extends (args: infer A) => unknown ? A : never;
