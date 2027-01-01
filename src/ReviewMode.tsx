import { useEffect, useMemo, useRef, useState } from "react";
import { OneScreen } from "./stubs";
import type { ApiResponse } from "./api";
import type { api } from "./api";
import { slotOfCard, type ExamCard, type Slot } from "./ExamMode";
import { QuestionText } from "./QuestionText";
import { ExplanationBox } from "./ExplanationBox";
import { AnswerOptions, FeedbackBanner, ScoreTally } from "./AnswerUI";

// Ôn lại — cố ý gọn: chỉ hai chồng Đúng / Sai (theo lần làm gần nhất),
// lọc theo chương hoặc theo bộ đề (524 thẻ / 87 câu khoa). Không tag
// Đang học / Đã vững / Đến hạn / sao ở đây; mục lục các phần chỉ ở tab Học.
// Bấm "Ôn ngay" thì làm lại chồng đó: câu sai quay lại cuối vòng, đúng đủ
// lượt mới ra khỏi vòng.

export type AnswerStat = ApiResponse<
  typeof api,
  "listAnswerStats"
>["stats"][number];
type SavedReview = ApiResponse<typeof api, "getSavedState">["review"];
type RoundKind = "wrong" | "correct" | "single";
export type ReviewGroup = "wrong" | "correct";

interface QueueItem {
  cardId: string;
  optionOrder: string[];
  needs: number;
}

interface RoundState {
  kind: RoundKind;
  label: string;
  queue: QueueItem[];
  totalUnique: number;
  masteredCount: number;
  correctPicks: number;
  wrongPicks: number;
  currentPicked: string | null;
  finished: boolean;
}

const LETTERS = ["A", "B", "C", "D", "E", "F"];
const HOUR = 3600_000;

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

function relativeTime(ms: number, now: number): string {
  const diff = now - ms;
  if (diff < 60_000) return "vừa xong";
  if (diff < HOUR) return `${Math.floor(diff / 60_000)} phút trước`;
  if (diff < 24 * HOUR) return `${Math.floor(diff / HOUR)} giờ trước`;
  return new Date(ms).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
  });
}

interface Classified {
  card: ExamCard;
  stat: AnswerStat | undefined;
  attempted: boolean;
  lastWrong: boolean;
  lastCorrect: boolean;
  mastered: boolean;
}

function classify(card: ExamCard, stat: AnswerStat | undefined): Classified {
  const attempted =
    stat !== undefined && stat.correctCount + stat.wrongCount > 0;
  return {
    card,
    stat,
    attempted,
    lastWrong: attempted && stat.lastResult === "wrong",
    lastCorrect: attempted && stat.lastResult === "correct",
    mastered: attempted && stat.correctStreak >= 2,
  };
}

export function ReviewMode({
  cards,
  facultyCards,
  exam40Cards,
  deche40Cards,
  stats,
  isLoading,
  initialGroup,
  savedReview,
  onSaveReview,
  onRecordAnswers,
  onResetStats,
  onRoundActiveChange,
}: {
  cards: ExamCard[];
  facultyCards: ExamCard[];
  exam40Cards: ExamCard[];
  deche40Cards: ExamCard[];
  stats: AnswerStat[];
  isLoading: boolean;
  initialGroup?: ReviewGroup;
  savedReview: SavedReview;
  onSaveReview: (state: SavedReview) => void;
  onRecordAnswers: (
    items: {
      cardId: string;
      slot: Slot;
      picked: string | null;
      correct: boolean;
    }[],
  ) => void;
  onResetStats: () => void;
  onRoundActiveChange: (active: boolean) => void;
}) {
  const [round, setRound] = useState<RoundState | null>(null);
  const [inRound, setInRound] = useState(false);
  // Mở Ôn lại là vào chồng câu sai trước, trừ khi nơi khác nhảy tới câu đúng.
  const [pile, setPile] = useState<ReviewGroup>(initialGroup ?? "wrong");
  const [sourceFilter, setSourceFilter] = useState<"all" | Slot>(
    "all",
  );
  const [chapter, setChapter] = useState(0); // 0 = mọi chương
  const [showCount, setShowCount] = useState(30);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const hydratedRef = useRef(false);
  const onSaveReviewRef = useRef(onSaveReview);
  onSaveReviewRef.current = onSaveReview;
  const now = useMemo(() => Date.now(), [stats]);

  const universe = useMemo(
    () =>
      [...cards, ...facultyCards, ...exam40Cards, ...deche40Cards].filter(
        (c) => c.options.length > 0 && c.correct.length === 1,
      ),
    [cards, facultyCards, exam40Cards, deche40Cards],
  );
  const cardById = useMemo(() => {
    const map = new Map<string, ExamCard>();
    for (const c of universe) map.set(c.id, c);
    return map;
  }, [universe]);
  const statById = useMemo(() => {
    const map = new Map<string, AnswerStat>();
    for (const s of stats) map.set(s.cardId, s);
    return map;
  }, [stats]);
  const classified = useMemo(
    () => universe.map((c) => classify(c, statById.get(c.id))),
    [universe, statById],
  );

  const wrongPool = useMemo(
    () =>
      classified
        .filter((c) => c.lastWrong)
        .sort(
          (a, b) =>
            (b.stat?.wrongCount ?? 0) - (a.stat?.wrongCount ?? 0) ||
            (b.stat?.lastAt ?? 0) - (a.stat?.lastAt ?? 0),
        ),
    [classified],
  );
  const correctPool = useMemo(
    () =>
      classified
        .filter((c) => c.lastCorrect)
        .sort((a, b) => (b.stat?.lastAt ?? 0) - (a.stat?.lastAt ?? 0)),
    [classified],
  );
  const pilePool = pile === "wrong" ? wrongPool : correctPool;

  // Restore an unfinished review round.
  useEffect(() => {
    if (hydratedRef.current || isLoading || universe.length === 0) return;
    hydratedRef.current = true;
    if (!savedReview) return;
    if (savedReview.queue.some((q) => !cardById.has(q.cardId))) return;
    setRound({
      ...savedReview,
      kind:
        savedReview.kind === "correct"
          ? "correct"
          : savedReview.kind === "single"
            ? "single"
            : "wrong",
      queue: savedReview.queue,
    });
    setInRound(!savedReview.finished);
  }, [isLoading, universe.length, savedReview, cardById]);

  // Persist the round whenever it changes.
  useEffect(() => {
    if (!hydratedRef.current) return;
    const id = window.setTimeout(() => {
      onSaveReviewRef.current(round);
    }, 300);
    return () => window.clearTimeout(id);
  }, [round]);

  useEffect(() => {
    onRoundActiveChange(inRound && round !== null && !round.finished);
  }, [inRound, round, onRoundActiveChange]);

  function startRound(kind: RoundKind, pool: Classified[], label: string) {
    if (pool.length === 0) return;
    setRound({
      kind,
      label,
      queue: pool.map((item) => ({
        cardId: item.card.id,
        optionOrder: shuffledCopy(item.card.options.map((o) => o.letter)),
        needs:
          kind === "correct" || item.mastered
            ? 1
            : (item.stat?.correctStreak ?? 0) >= 1
              ? 1
              : 2,
      })),
      totalUnique: pool.length,
      masteredCount: 0,
      correctPicks: 0,
      wrongPicks: 0,
      currentPicked: null,
      finished: false,
    });
    setConfirmDiscard(false);
    setInRound(true);
  }

  function pickInRound(letter: string) {
    if (!round || round.finished || round.currentPicked !== null) return;
    const current = round.queue[0];
    if (!current) return;
    const card = cardById.get(current.cardId);
    if (!card) return;
    const correct = card.correct.includes(letter);
    onRecordAnswers([
      {
        cardId: card.id,
        slot: slotOfCard(card),
        picked: letter,
        correct,
      },
    ]);
    setRound({
      ...round,
      currentPicked: letter,
      correctPicks: round.correctPicks + (correct ? 1 : 0),
      wrongPicks: round.wrongPicks + (correct ? 0 : 1),
    });
  }

  function advanceRound() {
    if (!round || round.currentPicked === null) return;
    const [current, ...rest] = round.queue;
    if (!current) return;
    const card = cardById.get(current.cardId);
    const correct =
      card !== undefined && card.correct.includes(round.currentPicked);
    let queue = rest;
    let masteredCount = round.masteredCount;
    if (correct) {
      const needs = current.needs - 1;
      if (needs > 0) {
        queue = [
          ...rest,
          {
            ...current,
            needs,
            optionOrder: shuffledCopy(
              card?.options.map((o) => o.letter) ?? current.optionOrder,
            ),
          },
        ];
      } else {
        masteredCount += 1;
      }
    } else {
      queue = [
        ...rest,
        {
          ...current,
          needs: Math.max(current.needs, 2),
          optionOrder: shuffledCopy(
            card?.options.map((o) => o.letter) ?? current.optionOrder,
          ),
        },
      ];
    }
    setRound({
      ...round,
      queue,
      masteredCount,
      currentPicked: null,
      finished: queue.length === 0,
    });
  }

  function discardRound() {
    setRound(null);
    setInRound(false);
    setConfirmDiscard(false);
  }

  if (isLoading) {
    return (
      <p className="mx-auto w-full max-w-2xl px-4 py-16 text-center text-[var(--dim)]">
        Đang tải lịch sử đúng/sai…
      </p>
    );
  }

  // --- Active review round -------------------------------------------------
  if (inRound && round) {
    if (round.finished) {
      const picks = round.correctPicks + round.wrongPicks;
      return (
        <section
          aria-label="Kết quả vòng ôn lại"
          className="mx-auto mt-5 w-full max-w-2xl px-4 pb-10"
        >
          <div className="rounded-[var(--radius)] border border-[var(--green)] bg-[var(--green-soft)] px-5 py-6 text-center">
            <p className="font-display text-2xl font-extrabold text-[var(--text)]">
              Xong vòng ôn!
            </p>
            <p className="mt-2 text-[15px] leading-relaxed text-[var(--dim)]">
              {round.label} · qua {round.masteredCount}/{round.totalUnique}{" "}
              câu · đúng {round.correctPicks} lượt · sai {round.wrongPicks}{" "}
              lượt
              {picks > 0 &&
                ` · chính xác ${Math.round((round.correctPicks / picks) * 100)}%`}
            </p>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={wrongPool.length === 0}
              onClick={() => startRound("wrong", wrongPool, "Ôn câu sai")}
              className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-3 font-display font-bold text-[var(--on-accent)] disabled:opacity-40"
            >
              Ôn câu sai ({wrongPool.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setInRound(false);
                setRound(null);
              }}
              className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-display font-semibold text-[var(--text)]"
            >
              Về danh sách đúng/sai
            </button>
          </div>
        </section>
      );
    }

    const current = round.queue[0];
    const card = current ? cardById.get(current.cardId) : undefined;
    if (!current || !card) return null;
    const stat = statById.get(card.id);
    const picked = round.currentPicked;
    const pickedCorrect = picked !== null && card.correct.includes(picked);
    const remainingNeeds = round.queue.reduce((n, q) => n + q.needs, 0);
    const progressPct = round.totalUnique
      ? Math.round((round.masteredCount / round.totalUnique) * 100)
      : 0;
    const options = current.optionOrder
      .map((origLetter, i) => {
        const opt = card.options.find((o) => o.letter === origLetter);
        return opt
          ? { letter: LETTERS[i] ?? String(i + 1), text: opt.text, origLetter }
          : null;
      })
      .filter((o): o is NonNullable<typeof o> => o !== null);

    return (
      <OneScreen maxWidth="42rem" className="bg-[var(--bg)] px-4">
        <div className="flex items-center justify-between gap-2 pt-3">
          <button
            type="button"
            onClick={() => setInRound(false)}
            className="px-1 text-left text-sm font-medium text-[var(--accent)] underline decoration-dotted underline-offset-4"
          >
            Thoát (lưu vòng ôn)
          </button>
          <p className="font-display text-sm font-semibold text-[var(--text)]">
            Qua {round.masteredCount}/{round.totalUnique} câu
          </p>
          <p className="min-w-16 text-right text-sm text-[var(--dim)]">
            còn {remainingNeeds} lượt đúng
          </p>
        </div>
        <ScoreTally
          className="mt-2"
          correct={round.correctPicks}
          wrong={round.wrongPicks}
          rest={round.queue.length}
          restLabel="○ Còn trong vòng"
          correctLabel="✓ Lượt đúng"
          wrongLabel="✗ Lượt sai"
        />
        <div
          className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-alt)]"
          role="progressbar"
          aria-valuenow={round.masteredCount}
          aria-valuemin={0}
          aria-valuemax={round.totalUnique}
          aria-label="Số câu đã qua trong vòng ôn"
        >
          <div
            className="h-full rounded-full bg-[var(--green)] transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <p className="mt-1.5 text-center text-[13px] text-[var(--dim)]">
          {round.label} · câu sai quay lại cuối vòng, đúng đủ lượt mới ra khỏi
          vòng. Thoát ra vào lại vẫn tiếp tục vòng này.
        </p>

        <OneScreen.Fill scroll className="py-4">
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-5 py-4 shadow-[0_2px_14px_rgba(28,25,23,0.08)]">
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
              {stat && stat.correctCount + stat.wrongCount > 0 && (
                <span className="text-[var(--dim)]">
                  {" "}
                  · đã đúng {stat.correctCount} · sai {stat.wrongCount} lần
                </span>
              )}
            </p>
            {card.confidence === "uncertain" && (
              <p className="mt-2 rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-3 py-2 text-sm font-medium text-[var(--text)]">
                <span className="font-display font-bold text-[var(--gold)]">
                  * Đáp án chưa chắc
                </span>{" "}
                — đáp án suy từ giáo trình, không phải đáp án chính thức của
                khoa.
              </p>
            )}
            <div className="mt-2">
              <QuestionText
                text={card.question}
                className="font-display text-[17px] font-semibold leading-relaxed text-[var(--text)]"
              />
            </div>
            <AnswerOptions
              options={options.map((opt) => ({
                letter: opt.letter,
                text: opt.text,
                value: opt.origLetter,
              }))}
              picked={picked}
              correctValue={card.correct[0] ?? ""}
              revealed={picked !== null}
              onPick={pickInRound}
            />
            {picked !== null && (
              <FeedbackBanner
                correct={pickedCorrect}
                note={
                  pickedCorrect
                    ? current.needs > 1
                      ? "Đúng thêm 1 lượt nữa câu này mới qua."
                      : "Câu này qua rồi, ra khỏi vòng."
                    : "Câu này quay lại cuối vòng để làm lại."
                }
              />
            )}
            {picked !== null && card.note.trim() !== "" && (
              <div className="mt-4 rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-4 py-3">
                <p className="text-sm font-semibold text-[var(--gold)]">
                  {card.confidence === "uncertain"
                    ? "Vì sao đáp án này chưa chắc"
                    : "Lưu ý đáp án"}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--text)]">
                  {card.note}
                </p>
              </div>
            )}
            {picked !== null && (
              <ExplanationBox
                key={`${card.id}-${picked}`}
                cardId={card.id}
                slot={slotOfCard(card)}
                picked={picked}
              />
            )}
          </div>
        </OneScreen.Fill>

        <div className="pb-3">
          <button
            type="button"
            disabled={picked === null}
            onClick={advanceRound}
            className="w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-3 font-display text-base font-bold text-[var(--on-accent)] disabled:opacity-40"
          >
            {picked === null ? "Chọn một đáp án để tiếp tục" : "Câu tiếp theo →"}
          </button>
        </div>
      </OneScreen>
    );
  }

  // --- Hai chồng Đúng / Sai + lọc chương / bộ đề ---------------------------
  const list = pilePool.filter((c) => {
    if (sourceFilter !== "all" && slotOfCard(c.card) !== sourceFilter)
      return false;
    if (chapter !== 0 && c.card.chapter !== chapter) return false;
    return true;
  });
  const chapterCount = (ch: number) =>
    pilePool.filter(
      (c) =>
        c.card.chapter === ch &&
        (sourceFilter === "all" || slotOfCard(c.card) === sourceFilter),
    ).length;
  const sourceCount = (src: Slot) =>
    pilePool.filter((c) => slotOfCard(c.card) === src).length;

  const openPile = (g: ReviewGroup) => {
    setPile(g);
    setShowCount(30);
  };

  return (
    <section
      aria-label="Ôn lại câu đúng câu sai"
      className="mx-auto mt-5 w-full max-w-2xl px-4 pb-10"
    >
      {round && !round.finished && (
        <div className="mb-5 rounded-[var(--radius)] border border-[var(--green)] bg-[var(--green-soft)] px-4 py-4">
          <p className="font-display text-base font-bold text-[var(--text)]">
            Vòng ôn đang dở — chưa mất đâu
          </p>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            {round.label} · qua {round.masteredCount}/{round.totalUnique} câu
            · đúng {round.correctPicks} lượt · sai {round.wrongPicks} lượt ·
            còn {round.queue.length} câu trong vòng
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setInRound(true)}
              className="rounded-[var(--radius)] bg-[var(--green)] px-4 py-3 font-display font-bold text-white"
            >
              Tiếp tục vòng ôn
            </button>
            <button
              type="button"
              onClick={() => {
                if (confirmDiscard) discardRound();
                else setConfirmDiscard(true);
              }}
              onBlur={() => setConfirmDiscard(false)}
              className="rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--surface)] px-4 py-3 font-display font-semibold text-[var(--accent)]"
            >
              {confirmDiscard ? "Chạm nữa để bỏ vòng" : "Bỏ vòng ôn"}
            </button>
          </div>
        </div>
      )}

      <div
        className="grid grid-cols-2 gap-2"
        role="group"
        aria-label="Chọn chồng câu sai hoặc câu đúng để coi lại"
      >
        <button
          type="button"
          aria-pressed={pile === "wrong"}
          onClick={() => openPile("wrong")}
          className={`rounded-[var(--radius)] border px-3 py-3 text-left font-display ${
            pile === "wrong"
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
              : "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
          }`}
        >
          <span className="block text-2xl font-extrabold leading-none">
            ✗ {wrongPool.length}
          </span>
          <span className="mt-1 block text-sm font-bold">Câu sai</span>
        </button>
        <button
          type="button"
          aria-pressed={pile === "correct"}
          onClick={() => openPile("correct")}
          className={`rounded-[var(--radius)] border px-3 py-3 text-left font-display ${
            pile === "correct"
              ? "border-[var(--green)] bg-[var(--green)] text-white"
              : "border-[var(--green)] bg-[var(--green-soft)] text-[var(--green)]"
          }`}
        >
          <span className="block text-2xl font-extrabold leading-none">
            ✓ {correctPool.length}
          </span>
          <span className="mt-1 block text-sm font-bold">Câu đúng</span>
        </button>
      </div>
      <p className="mt-2 text-sm text-[var(--dim)]">
        Theo lần làm gần nhất ở Học, Ôn thi và vòng ôn. Lọc thêm theo chương
        hoặc bộ đề ở dưới.
      </p>

      <div
        className="mt-3 flex flex-wrap gap-1.5"
        role="group"
        aria-label="Lọc theo chương"
      >
        <Chip
          active={chapter === 0}
          onClick={() => {
            setChapter(0);
            setShowCount(30);
          }}
          label={`Mọi chương (${[1, 2, 3, 4, 5, 6].reduce((n, ch) => n + chapterCount(ch), 0)})`}
        />
        {[1, 2, 3, 4, 5, 6].map((ch) => (
          <Chip
            key={ch}
            active={chapter === ch}
            onClick={() => {
              setChapter(ch);
              setShowCount(30);
            }}
            label={`Chương ${ch} (${chapterCount(ch)})`}
          />
        ))}
      </div>
      <div
        className="mt-2 flex flex-wrap gap-1.5"
        role="group"
        aria-label="Lọc theo bộ đề"
      >
        <Chip
          active={sourceFilter === "all"}
          onClick={() => {
            setSourceFilter("all");
            setShowCount(30);
          }}
          label={`Cả bốn bộ (${pilePool.length})`}
        />
        <Chip
          active={sourceFilter === "deck"}
          onClick={() => {
            setSourceFilter("deck");
            setShowCount(30);
          }}
          label={`524 thẻ (${sourceCount("deck")})`}
        />
        <Chip
          active={sourceFilter === "faculty87"}
          onClick={() => {
            setSourceFilter("faculty87");
            setShowCount(30);
          }}
          label={`Đề 87 câu khoa (${sourceCount("faculty87")})`}
        />
        <Chip
          active={sourceFilter === "exam40"}
          onClick={() => {
            setSourceFilter("exam40");
            setShowCount(30);
          }}
          label={`Đề thi 40 câu 27/12 (${sourceCount("exam40")})`}
        />
        <Chip
          active={sourceFilter === "deche40"}
          onClick={() => {
            setSourceFilter("deche40");
            setShowCount(30);
          }}
          label={`Đề chế mới 31/12 (${sourceCount("deche40")})`}
        />
      </div>

      <div
        className={`mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius)] border px-3 py-2.5 ${
          pile === "wrong"
            ? "border-[var(--accent)] bg-[var(--accent-soft)]"
            : "border-[var(--green)] bg-[var(--green-soft)]"
        }`}
        role="status"
      >
        <p
          className={`font-display text-[15px] font-bold ${
            pile === "wrong" ? "text-[var(--accent)]" : "text-[var(--green)]"
          }`}
        >
          {pile === "wrong"
            ? `✗ Câu sai — ${list.length} câu`
            : `✓ Câu đúng — ${list.length} câu`}
          {list.length > showCount && (
            <span className="font-medium text-[var(--dim)]">
              {" "}
              · đang hiện {showCount} câu đầu
            </span>
          )}
        </p>
        {list.length > 0 && (
          <button
            type="button"
            onClick={() =>
              startRound(
                pile,
                list,
                pile === "wrong" ? "Ôn câu sai" : "Ôn câu đúng",
              )
            }
            className={`ml-auto rounded-full px-3 py-1.5 font-display text-sm font-bold ${
              pile === "wrong"
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "bg-[var(--green)] text-white"
            }`}
          >
            Ôn ngay {list.length} câu này
          </button>
        )}
      </div>

      {list.length === 0 ? (
        <div className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-6 text-center">
          <p className="text-[var(--text)]">
            {pile === "wrong"
              ? "Không có câu sai nào ở bộ lọc này. Làm vài câu ở Học hoặc Ôn thi, câu sai sẽ tự gom về đây."
              : "Không có câu đúng nào ở bộ lọc này."}
          </p>
        </div>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {list.slice(0, showCount).map((item) => (
            <ReviewListItem
              key={item.card.id}
              item={item}
              now={now}
              onRedo={() => startRound("single", [item], "Làm lại 1 câu")}
            />
          ))}
        </ul>
      )}
      {list.length > showCount && (
        <button
          type="button"
          onClick={() => setShowCount((n) => n + 50)}
          className="mt-3 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)]"
        >
          Hiện thêm câu ({list.length - showCount} câu nữa)
        </button>
      )}

      <button
        type="button"
        onClick={() => {
          if (confirmReset) {
            onResetStats();
            setConfirmReset(false);
            discardRound();
          } else {
            setConfirmReset(true);
          }
        }}
        onBlur={() => setConfirmReset(false)}
        className="mt-8 w-full px-2 py-1 text-sm text-[var(--dim)] underline decoration-dotted underline-offset-4"
      >
        {confirmReset
          ? "Chạm nữa để xoá toàn bộ lịch sử đúng/sai"
          : "Xoá lịch sử đúng/sai, học lại từ đầu"}
      </button>
    </section>
  );
}

function Chip({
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

function ReviewListItem({
  item,
  now,
  onRedo,
}: {
  item: Classified;
  now: number;
  onRedo: () => void;
}) {
  const { card, stat } = item;
  const correctOpt = card.options.find((o) =>
    card.correct.includes(o.letter),
  );
  const pickedOpt = stat?.lastPicked
    ? card.options.find((o) => o.letter === stat.lastPicked)
    : undefined;

  return (
    <li className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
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
        {card.confidence === "uncertain" && (
          <span className="ml-1 rounded-full bg-[var(--gold-soft)] px-2 py-0.5 font-display font-bold text-[var(--gold)]">
            * Chưa chắc
          </span>
        )}
        {stat && stat.correctCount + stat.wrongCount > 0 && (
          <span className="text-[var(--dim)]">
            {" "}
            · đúng {stat.correctCount} · sai {stat.wrongCount} lần
            {stat.lastAt !== null && ` · ${relativeTime(stat.lastAt, now)}`}
          </span>
        )}
      </p>
      <p className="mt-1.5 line-clamp-3 text-[15px] font-medium leading-relaxed text-[var(--text)]">
        {card.question}
      </p>
      <details className="mt-2">
        <summary className="cursor-pointer text-sm font-medium text-[var(--accent)]">
          Xem đáp án và lần chọn gần nhất
        </summary>
        <div className="mt-2 space-y-1.5 text-[15px] leading-relaxed">
          {pickedOpt && (
            <p
              className={
                item.lastCorrect
                  ? "text-[var(--green)]"
                  : "text-[var(--accent)]"
              }
            >
              {item.lastCorrect ? "✓" : "✗"} Lần gần nhất bro chọn:{" "}
              {pickedOpt.text}
            </p>
          )}
          {item.attempted && !pickedOpt && (
            <p className="text-[var(--accent)]">
              ○ Lần gần nhất bro bỏ trống câu này.
            </p>
          )}
          <p className="font-medium text-[var(--green)]">
            ✓ Đáp án đúng: {correctOpt?.text ?? card.correct.join(", ")}
            {card.confidence === "uncertain" && " (đáp án suy, chưa chắc)"}
          </p>
          <ul className="space-y-1 pt-1">
            {card.options.map((opt) => (
              <li
                key={opt.letter}
                className={`rounded-[var(--radius)] border px-3 py-2 text-sm ${
                  card.correct.includes(opt.letter)
                    ? "border-[var(--green)] bg-[var(--green-soft)] text-[var(--text)]"
                    : stat?.lastPicked === opt.letter
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]"
                      : "border-[var(--border)] text-[var(--dim)]"
                }`}
              >
                <span className="font-display font-bold">{opt.letter}.</span>{" "}
                {opt.text}
              </li>
            ))}
          </ul>
          {card.note.trim() !== "" && (
            <p className="rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-3 py-2 text-sm leading-relaxed text-[var(--text)]">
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
            picked={stat?.lastPicked ?? null}
          />
        </div>
      </details>
      <button
        type="button"
        onClick={onRedo}
        className="mt-2.5 w-full rounded-[var(--radius)] border border-[var(--accent)] px-4 py-2 font-display text-[15px] font-semibold text-[var(--accent)]"
      >
        Làm lại câu này
      </button>
    </li>
  );
}
