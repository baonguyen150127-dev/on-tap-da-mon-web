// Khung ôn tập dùng chung cho mọi môn ngoài TTHCM (LSĐ, KTCT, môn thêm
// sau này): flashcard trả lời chủ động chấm đúng/sai ngay, trắc nghiệm
// chấm điểm, đống đúng/sai, tiến độ theo chương, và màn nạp câu hỏi.
// Môn chưa có dữ liệu hiện trạng thái trống — không bịa câu hỏi.

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";

import { AnswerOptions, FeedbackBanner, ScoreTally } from "./AnswerUI";
import { ExplanationBox } from "./ExplanationBox";
import { QuestionText } from "./QuestionText";
import type { AnswerStat } from "./ReviewMode";
import type { SubjectInfo } from "./SubjectHome";

type SubjectDeck = ApiResponse<typeof api, "getSubjectDeck">;
export type GenericCard = SubjectDeck["cards"][number];
export type GenericTab = "study" | "quiz" | "piles" | "import";

interface RecordItem {
  cardId: string;
  subjectId: string;
  slot: "deck";
  picked: string | null;
  correct: boolean;
}

function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function shuffled<T>(arr: T[]): T[] {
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

export function GenericSubject({
  subject,
  cards,
  chapters,
  sources,
  isLoading,
  stats,
  initialTab,
  initialChapter,
  onRecordAnswers,
  onToggleStar,
}: {
  subject: SubjectInfo;
  cards: GenericCard[];
  chapters: SubjectDeck["chapters"];
  sources: string[];
  isLoading: boolean;
  stats: AnswerStat[];
  initialTab: GenericTab;
  initialChapter: number;
  onRecordAnswers: (items: RecordItem[]) => void;
  onToggleStar: (cardId: string, starred: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<GenericTab>(
    cards.length === 0 && initialTab !== "import" ? "import" : initialTab,
  );
  const statById = useMemo(() => {
    const map = new Map<string, AnswerStat>();
    for (const stat of stats) {
      if (stat.subjectId === subject.id) map.set(stat.cardId, stat);
    }
    return map;
  }, [stats, subject.id]);
  const wrongCards = cards.filter(
    (c) => statById.get(c.id)?.lastResult === "wrong",
  );
  const correctCards = cards.filter(
    (c) => statById.get(c.id)?.lastResult === "correct",
  );

  const tabs: { key: GenericTab; label: string }[] = [
    { key: "study", label: "Học" },
    { key: "quiz", label: "Trắc nghiệm" },
    {
      key: "piles",
      label: `Đúng/Sai${wrongCards.length > 0 ? ` · ${wrongCards.length} sai` : ""}`,
    },
    { key: "import", label: "Nạp dữ liệu" },
  ];

  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-10">
      <div
        className="mt-4 grid grid-cols-4 gap-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface-alt)] p-1"
        role="group"
        aria-label={`Chế độ học môn ${subject.shortName}`}
      >
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-[calc(var(--radius)-4px)] px-1 py-2 font-display text-[15px] font-semibold ${
              tab === t.key
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "text-[var(--dim)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <p className="py-16 text-center text-[var(--dim)]">
          Đang tải dữ liệu môn {subject.shortName}…
        </p>
      ) : cards.length === 0 && tab !== "import" ? (
        <div className="mt-6 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 text-center">
          <p className="font-display text-lg font-bold text-[var(--text)]">
            Môn {subject.shortName} chưa có dữ liệu
          </p>
          <p className="mt-2 text-[15px] leading-relaxed text-[var(--dim)]">
            Nạp câu hỏi từ đề cương của mình vào là học được ngay.
          </p>
          <button
            type="button"
            onClick={() => setTab("import")}
            className="mt-4 rounded-[var(--radius)] bg-[var(--accent)] px-5 py-2.5 font-display text-base font-semibold text-[var(--on-accent)]"
          >
            Nạp câu hỏi
          </button>
        </div>
      ) : tab === "study" ? (
        <StudyTab
          subject={subject}
          cards={cards}
          chapters={chapters}
          sources={sources}
          statById={statById}
          initialChapter={initialChapter}
          onRecordAnswers={onRecordAnswers}
          onToggleStar={onToggleStar}
          onGoPiles={() => setTab("piles")}
        />
      ) : tab === "quiz" ? (
        <QuizTab
          subject={subject}
          cards={cards}
          chapters={chapters}
          initialChapter={initialChapter}
          onRecordAnswers={onRecordAnswers}
          onGoPiles={() => setTab("piles")}
        />
      ) : tab === "piles" ? (
        <PilesTab
          subject={subject}
          wrongCards={wrongCards}
          correctCards={correctCards}
          statById={statById}
          onStudyWrong={() => setTab("study")}
        />
      ) : (
        <ImportTab
          subject={subject}
          cardCount={cards.length}
          onImported={() => {
            void queryClient.invalidateQueries({
              queryKey: ["subjectDeck", subject.id],
            });
            void queryClient.invalidateQueries({ queryKey: ["subjects"] });
          }}
        />
      )}
    </main>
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

function StudyTab({
  subject,
  cards,
  chapters,
  sources,
  statById,
  initialChapter,
  onRecordAnswers,
  onToggleStar,
  onGoPiles,
}: {
  subject: SubjectInfo;
  cards: GenericCard[];
  chapters: SubjectDeck["chapters"];
  sources: string[];
  statById: Map<string, AnswerStat>;
  initialChapter: number;
  onRecordAnswers: (items: RecordItem[]) => void;
  onToggleStar: (cardId: string, starred: boolean) => void;
  onGoPiles: () => void;
}) {
  const queryClient = useQueryClient();
  const [chapter, setChapter] = useState(initialChapter);
  const [source, setSource] = useState("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "new" | "known" | "unknown" | "wrong"
  >("all");
  const [search, setSearch] = useState("");
  const [shuffleOn, setShuffleOn] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [session, setSession] = useState<Record<string, "correct" | "wrong">>(
    {},
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = fold(search.trim());
    const list = cards.filter((c) => {
      if (chapter !== 0 && c.chapter !== chapter) return false;
      if (source !== "all" && c.source !== source) return false;
      if (statusFilter === "wrong") {
        if (statById.get(c.id)?.lastResult !== "wrong") return false;
      } else if (statusFilter !== "all" && c.status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = fold(
          [c.question, ...c.options.map((o) => o.text)].join(" "),
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return shuffleOn ? shuffled(list) : list;
    // shuffleSeed re-rolls the order when toggled/re-shuffled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, chapter, source, statusFilter, search, shuffleOn, shuffleSeed, statById]);

  useEffect(() => {
    setIndex(0);
    setSelected(null);
  }, [chapter, source, statusFilter, search, shuffleOn, shuffleSeed]);
  useEffect(() => {
    setSelected(null);
    setConfirmDelete(false);
  }, [index]);
  useEffect(() => {
    if (filtered.length > 0 && index >= filtered.length) {
      setIndex(filtered.length - 1);
    }
  }, [filtered.length, index]);

  const card: GenericCard | undefined = filtered[index];
  const sessionCorrect = Object.values(session).filter(
    (v) => v === "correct",
  ).length;
  const sessionWrong = Object.values(session).filter(
    (v) => v === "wrong",
  ).length;
  const knownTotal = cards.filter((c) => c.status === "known").length;

  const markMutation = useMutation({
    mutationFn: (args: {
      cardId: string;
      status: "known" | "unknown" | "new";
    }) => api.setCardStatus(args),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({
        queryKey: ["subjectDeck", subject.id],
      });
      void queryClient.invalidateQueries({ queryKey: ["subjects"] });
    },
    onError: () =>
      setActionError("Lưu trạng thái chưa được. Kiểm tra kết nối rồi thử lại."),
  });
  const deleteMutation = useMutation({
    mutationFn: (cardId: string) => api.deleteImportedQuestion({ cardId }),
    onSuccess: () => {
      setConfirmDelete(false);
      void queryClient.invalidateQueries({
        queryKey: ["subjectDeck", subject.id],
      });
      void queryClient.invalidateQueries({ queryKey: ["subjects"] });
      void queryClient.invalidateQueries({ queryKey: ["answerStats"] });
    },
    onError: () => setActionError("Xoá câu này chưa được. Thử lại sau."),
  });

  function pick(letter: string) {
    if (!card || selected !== null) return;
    setSelected(letter);
    const correct = card.correct.includes(letter);
    setSession((prev) => ({
      ...prev,
      [card.id]: correct ? "correct" : "wrong",
    }));
    onRecordAnswers([
      {
        cardId: card.id,
        subjectId: subject.id,
        slot: "deck",
        picked: letter,
        correct,
      },
    ]);
  }

  return (
    <section aria-label={`Học flashcard ${subject.shortName}`} className="mt-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-lg font-bold text-[var(--text)]">
          Đã thuộc {knownTotal}
          <span className="text-[var(--dim)]"> / {cards.length} câu</span>
        </p>
        <p className="text-sm text-[var(--dim)]">
          {chapters.length} chương · {sources.length} nguồn
        </p>
      </div>
      <div
        className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-alt)]"
        role="progressbar"
        aria-valuenow={knownTotal}
        aria-valuemin={0}
        aria-valuemax={cards.length}
        aria-label="Số câu đã thuộc trên tổng số"
      >
        <div
          className="h-full rounded-full bg-[var(--green)] transition-[width] duration-300"
          style={{
            width: cards.length > 0 ? `${(knownTotal / cards.length) * 100}%` : "0%",
          }}
        />
      </div>
      <ScoreTally
        className="mt-3"
        correct={sessionCorrect}
        wrong={sessionWrong}
        rest={
          sessionCorrect + sessionWrong > 0
            ? `${Math.round((sessionCorrect / (sessionCorrect + sessionWrong)) * 100)}%`
            : "—"
        }
        restLabel={`Chính xác · đã làm ${sessionCorrect + sessionWrong} câu`}
        onCorrect={onGoPiles}
        onWrong={onGoPiles}
        correctAriaLabel="Coi lại đống câu đúng"
        wrongAriaLabel="Coi lại đống câu sai"
      />

      {/* Tiến độ theo chương */}
      <ul className="mt-4 space-y-1.5" aria-label="Tiến độ theo chương">
        {chapters.map((ch) => (
          <li key={ch.chapter}>
            <button
              type="button"
              onClick={() => setChapter(ch.chapter)}
              aria-label={`Lọc chương ${ch.chapter}: đã thuộc ${ch.known} trên ${ch.total} câu`}
              className="flex w-full items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left"
            >
              <span className="w-24 shrink-0 font-display text-sm font-bold text-[var(--text)]">
                Chương {ch.chapter}
              </span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface-alt)]">
                <span
                  className="block h-full rounded-full bg-[var(--green)]"
                  style={{
                    width: ch.total > 0 ? `${(ch.known / ch.total) * 100}%` : "0%",
                  }}
                />
              </span>
              <span className="shrink-0 text-[13px] text-[var(--dim)]">
                {ch.known}/{ch.total} đã thuộc · {ch.fresh} chưa học
              </span>
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-4 space-y-3">
        <label htmlFor="generic-search" className="sr-only">
          Tìm câu hỏi
        </label>
        <input
          id="generic-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Tìm câu hỏi… (gõ không dấu cũng được)"
          className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
        />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo chương">
          <Chip
            active={chapter === 0}
            onClick={() => setChapter(0)}
            label={`Tất cả (${cards.length})`}
          />
          {chapters.map((ch) => (
            <Chip
              key={ch.chapter}
              active={chapter === ch.chapter}
              onClick={() => setChapter(ch.chapter)}
              label={`Chương ${ch.chapter} (${ch.total})`}
            />
          ))}
        </div>
        {sources.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo nguồn">
            <Chip
              active={source === "all"}
              onClick={() => setSource("all")}
              label="Mọi nguồn"
            />
            {sources.map((s) => (
              <Chip
                key={s}
                active={source === s}
                onClick={() => setSource(s)}
                label={s}
              />
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc theo trạng thái">
          <Chip active={statusFilter === "all"} onClick={() => setStatusFilter("all")} label="Mọi trạng thái" />
          <Chip active={statusFilter === "new"} onClick={() => setStatusFilter("new")} label="Chưa học" />
          <Chip active={statusFilter === "known"} onClick={() => setStatusFilter("known")} label="Đã thuộc" />
          <Chip active={statusFilter === "unknown"} onClick={() => setStatusFilter("unknown")} label="Chưa thuộc" />
          <Chip active={statusFilter === "wrong"} onClick={() => setStatusFilter("wrong")} label="✗ Sai gần nhất" />
          <button
            type="button"
            aria-pressed={shuffleOn}
            onClick={() => {
              setShuffleSeed((n) => n + 1);
              setShuffleOn((v) => !v);
            }}
            className={`ml-auto rounded-full border px-3 py-1.5 text-sm font-medium ${
              shuffleOn
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
            }`}
          >
            Trộn thẻ{shuffleOn ? " · Đang bật" : ""}
          </button>
        </div>
      </div>

      {!card ? (
        <div className="mt-5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
          <p className="text-[var(--text)]">Không có câu nào khớp bộ lọc này.</p>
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
          <p className="mb-2 mt-5 text-center text-sm text-[var(--dim)]">
            Câu {index + 1} / {filtered.length}
          </p>
          <div key={card.id} className="card-face-anim">
            <div className="flex min-h-[340px] flex-col rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] shadow-[0_2px_14px_rgba(28,25,23,0.08)]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-5 pb-2 pt-4 text-[13px]">
                <span className="font-display font-bold uppercase tracking-wide text-[var(--accent)]">
                  Chương {card.chapter}
                </span>
                <span aria-hidden="true" className="text-[var(--border)]">|</span>
                <span className="text-[var(--dim)]">{card.source}</span>
                <span className="ml-auto flex items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 font-medium ${
                      card.status === "known"
                        ? "bg-[var(--green-soft)] text-[var(--green)]"
                        : card.status === "unknown"
                          ? "bg-[var(--gold-soft)] text-[var(--gold)]"
                          : "bg-[var(--surface-alt)] text-[var(--dim)]"
                    }`}
                  >
                    {card.status === "known"
                      ? "Đã thuộc"
                      : card.status === "unknown"
                        ? "Chưa thuộc"
                        : "Chưa học"}
                  </span>
                  <button
                    type="button"
                    aria-pressed={statById.get(card.id)?.starred ?? false}
                    aria-label={
                      statById.get(card.id)?.starred
                        ? "Bỏ đánh dấu sao câu này"
                        : "Đánh dấu sao câu khó này"
                    }
                    onClick={() =>
                      onToggleStar(
                        card.id,
                        !(statById.get(card.id)?.starred ?? false),
                      )
                    }
                    className={`rounded-full border px-2.5 py-1 text-sm font-bold ${
                      statById.get(card.id)?.starred
                        ? "border-[var(--gold)] bg-[var(--gold-soft)] text-[var(--gold)]"
                        : "border-[var(--border)] text-[var(--dim)]"
                    }`}
                  >
                    ★
                  </button>
                </span>
              </div>
              <div className="flex-1 px-5 pb-4">
                <QuestionText
                  text={card.question}
                  className="font-display text-[17px] font-semibold leading-relaxed text-[var(--text)]"
                />
                <AnswerOptions
                  options={card.options.map((opt) => ({
                    letter: opt.letter,
                    text: opt.text,
                    value: opt.letter,
                  }))}
                  picked={selected}
                  correctValue={card.correct[0] ?? ""}
                  revealed={selected !== null}
                  onPick={pick}
                />
                {selected !== null && (
                  <FeedbackBanner
                    correct={card.correct.includes(selected)}
                    correctLetter={card.correct.join(", ")}
                    note={`Phiên này: đúng ${sessionCorrect} · sai ${sessionWrong}`}
                  />
                )}
                {selected !== null && card.note.trim() !== "" && (
                  <div className="mt-4 rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-4 py-3">
                    <p className="text-sm font-semibold text-[var(--gold)]">
                      Giải thích / lưu ý
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--text)]">
                      {card.note}
                    </p>
                  </div>
                )}
                {selected !== null && (
                  <ExplanationBox
                    key={`${card.id}-${selected}`}
                    cardId={card.id}
                    slot="deck"
                    picked={selected}
                  />
                )}
              </div>
              <div className="border-t border-[var(--border)] px-5 py-3">
                {selected === null ? (
                  <p className="py-1 text-center text-sm text-[var(--dim)]">
                    Chọn một đáp án — đúng xanh, sai đỏ hiện ngay.
                  </p>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSelected(null)}
                      className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)]"
                    >
                      Làm lại câu này
                    </button>
                    {index < filtered.length - 1 && (
                      <button
                        type="button"
                        onClick={() => setIndex((i) => i + 1)}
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
          <button
            type="button"
            disabled={deleteMutation.isPending}
            onClick={() => {
              if (confirmDelete) deleteMutation.mutate(card.id);
              else setConfirmDelete(true);
            }}
            onBlur={() => setConfirmDelete(false)}
            className="mt-2 w-full px-2 py-1 text-sm text-[var(--dim)] underline decoration-dotted underline-offset-4"
          >
            {confirmDelete
              ? "Chạm nữa để xoá hẳn câu này khỏi môn"
              : "Xoá câu này (nạp nhầm)"}
          </button>
        </>
      )}
    </section>
  );
}

function QuizTab({
  subject,
  cards,
  chapters,
  initialChapter,
  onRecordAnswers,
  onGoPiles,
}: {
  subject: SubjectInfo;
  cards: GenericCard[];
  chapters: SubjectDeck["chapters"];
  initialChapter: number;
  onRecordAnswers: (items: RecordItem[]) => void;
  onGoPiles: () => void;
}) {
  const queryClient = useQueryClient();
  const [chapter, setChapter] = useState(initialChapter);
  const [count, setCount] = useState(40);
  const [paper, setPaper] = useState<GenericCard[] | null>(null);
  const [answers, setAnswers] = useState<(string | null)[]>([]);
  const [index, setIndex] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [durationSec, setDurationSec] = useState(0);

  const pool = useMemo(
    () =>
      cards.filter(
        (c) =>
          c.options.length > 0 &&
          c.correct.length === 1 &&
          (chapter === 0 || c.chapter === chapter),
      ),
    [cards, chapter],
  );

  const recordAttempt = useMutation({
    mutationFn: (args: {
      subjectId: string;
      scopeLabel: string;
      total: number;
      correct: number;
      durationSec: number;
    }) => api.recordExamAttempt(args),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["subjects"] }),
  });

  function start() {
    const picked = shuffled(pool).slice(0, Math.min(count, pool.length));
    setPaper(picked);
    setAnswers(picked.map(() => null));
    setIndex(0);
    setSubmitted(false);
    setStartedAt(Date.now());
    setDurationSec(0);
  }

  function submit() {
    if (!paper || submitted) return;
    const secs = Math.round((Date.now() - startedAt) / 1000);
    setDurationSec(secs);
    setSubmitted(true);
    const items: RecordItem[] = paper.map((card, i) => ({
      cardId: card.id,
      subjectId: subject.id,
      slot: "deck" as const,
      picked: answers[i] ?? null,
      correct: answers[i] != null && card.correct.includes(answers[i] ?? ""),
    }));
    onRecordAnswers(items);
    recordAttempt.mutate({
      subjectId: subject.id,
      scopeLabel: `${subject.shortName} · ${chapter === 0 ? "Tất cả chương" : `Chương ${chapter}`} · ${paper.length} câu`,
      total: paper.length,
      correct: items.filter((i) => i.correct).length,
      durationSec: secs,
    });
  }

  if (!paper) {
    return (
      <section aria-label={`Trắc nghiệm ${subject.shortName}`} className="mt-4">
        <p className="font-display text-lg font-bold text-[var(--text)]">
          Làm bài trắc nghiệm {subject.shortName}
        </p>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Chọn phạm vi và số câu, làm xong nộp bài chấm điểm ngay.
        </p>
        <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Phạm vi chương">
          <Chip
            active={chapter === 0}
            onClick={() => setChapter(0)}
            label={`Tất cả chương (${cards.length})`}
          />
          {chapters.map((ch) => (
            <Chip
              key={ch.chapter}
              active={chapter === ch.chapter}
              onClick={() => setChapter(ch.chapter)}
              label={`Chương ${ch.chapter} (${ch.total})`}
            />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Số câu">
          {[10, 20, 40].map((n) => (
            <Chip
              key={n}
              active={count === n}
              onClick={() => setCount(n)}
              label={`${n} câu`}
            />
          ))}
          <Chip
            active={count === 10000}
            onClick={() => setCount(10000)}
            label="Tất cả"
          />
        </div>
        <button
          type="button"
          disabled={pool.length === 0}
          onClick={start}
          className="mt-5 w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-3 font-display text-base font-semibold text-[var(--on-accent)] disabled:opacity-40"
        >
          Bắt đầu làm bài ({Math.min(count, pool.length)} câu)
        </button>
      </section>
    );
  }

  const correctCount = paper.filter(
    (card, i) => answers[i] != null && card.correct.includes(answers[i] ?? ""),
  ).length;
  const blankCount = answers.filter((a) => a === null).length;
  const wrongCount = paper.length - correctCount - blankCount;
  const current: GenericCard | undefined = paper[index];

  if (submitted) {
    return (
      <section aria-label="Kết quả trắc nghiệm" className="mt-4">
        <p className="text-center font-display text-2xl font-extrabold text-[var(--text)]">
          {correctCount}/{paper.length} câu đúng
          <span className="text-[var(--dim)]">
            {" "}
            · {((correctCount / paper.length) * 10).toFixed(2)} điểm
          </span>
        </p>
        <p className="mt-1 text-center text-sm text-[var(--dim)]">
          Thời gian làm bài: {Math.floor(durationSec / 60)} phút{" "}
          {durationSec % 60} giây
        </p>
        <ScoreTally
          className="mt-3"
          correct={correctCount}
          wrong={wrongCount}
          rest={blankCount}
          restLabel="○ Bỏ trống"
          onCorrect={onGoPiles}
          onWrong={onGoPiles}
          correctAriaLabel="Coi lại đống câu đúng"
          wrongAriaLabel="Coi lại đống câu sai"
        />
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setPaper(null)}
            className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)]"
          >
            Làm bài khác
          </button>
          <button
            type="button"
            onClick={start}
            className="flex-1 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-display font-semibold text-[var(--on-accent)]"
          >
            Làm lại đề mới
          </button>
        </div>
        <ul className="mt-5 space-y-3">
          {paper.map((card, i) => {
            const picked = answers[i] ?? null;
            const isCorrect =
              picked !== null && card.correct.includes(picked);
            return (
              <li
                key={card.id}
                className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <p className="text-[13px] font-semibold text-[var(--dim)]">
                  Câu {i + 1} · Chương {card.chapter} ·{" "}
                  {picked === null
                    ? "○ Bỏ trống"
                    : isCorrect
                      ? "✓ Đúng"
                      : "✗ Sai"}
                </p>
                <QuestionText
                  text={card.question}
                  className="mt-1 font-display text-[16px] font-semibold leading-relaxed text-[var(--text)]"
                />
                <AnswerOptions
                  options={card.options.map((opt) => ({
                    letter: opt.letter,
                    text: opt.text,
                    value: opt.letter,
                  }))}
                  picked={picked}
                  correctValue={card.correct[0] ?? ""}
                  revealed
                  onPick={() => undefined}
                />
                {card.note.trim() !== "" && (
                  <p className="mt-3 whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-3 py-2 text-[15px] leading-relaxed text-[var(--text)]">
                    {card.note}
                  </p>
                )}
                <ExplanationBox
                  cardId={card.id}
                  slot="deck"
                  picked={picked}
                />
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  return (
    <section aria-label="Đang làm bài trắc nghiệm" className="mt-4">
      <div className="flex items-center justify-between gap-2 text-sm text-[var(--dim)]">
        <p>
          Câu {index + 1}/{paper.length} · đã trả lời{" "}
          {answers.filter((a) => a !== null).length}
        </p>
        <button
          type="button"
          onClick={() => setPaper(null)}
          className="px-2 font-medium text-[var(--accent)] underline decoration-dotted underline-offset-4"
        >
          Bỏ bài này
        </button>
      </div>
      <div
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-alt)]"
        role="progressbar"
        aria-valuenow={answers.filter((a) => a !== null).length}
        aria-valuemin={0}
        aria-valuemax={paper.length}
        aria-label="Số câu đã trả lời"
      >
        <div
          className="h-full rounded-full bg-[var(--accent)]"
          style={{
            width: `${(answers.filter((a) => a !== null).length / paper.length) * 100}%`,
          }}
        />
      </div>
      {current && (
        <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <p className="text-[13px] font-display font-bold uppercase tracking-wide text-[var(--accent)]">
            Chương {current.chapter} · {current.source}
          </p>
          <QuestionText
            text={current.question}
            className="mt-2 font-display text-[17px] font-semibold leading-relaxed text-[var(--text)]"
          />
          <AnswerOptions
            options={current.options.map((opt) => ({
              letter: opt.letter,
              text: opt.text,
              value: opt.letter,
            }))}
            picked={answers[index] ?? null}
            correctValue=""
            revealed={false}
            onPick={(letter) =>
              setAnswers((prev) =>
                prev.map((a, i) => (i === index ? letter : a)),
              )
            }
          />
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => setIndex((i) => Math.max(0, i - 1))}
          className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)] disabled:opacity-40"
        >
          ← Câu trước
        </button>
        {index < paper.length - 1 ? (
          <button
            type="button"
            onClick={() => setIndex((i) => i + 1)}
            className="flex-1 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-display font-semibold text-[var(--on-accent)]"
          >
            Câu tiếp →
          </button>
        ) : (
          <button
            type="button"
            onClick={submit}
            className="flex-1 rounded-[var(--radius)] bg-[var(--green)] px-4 py-2.5 font-display font-semibold text-white"
          >
            Nộp bài chấm điểm
          </button>
        )}
      </div>
      {index < paper.length - 1 && (
        <button
          type="button"
          onClick={submit}
          className="mt-2 w-full px-2 py-1 text-sm font-medium text-[var(--green)] underline decoration-dotted underline-offset-4"
        >
          Nộp bài luôn (còn {blankCount} câu trống)
        </button>
      )}
      <div
        className="mt-3 flex flex-wrap gap-1.5"
        role="group"
        aria-label="Điều hướng câu hỏi"
      >
        {paper.map((card, i) => (
          <button
            key={card.id}
            type="button"
            onClick={() => setIndex(i)}
            aria-label={`Tới câu ${i + 1}${answers[i] ? ", đã trả lời" : ", chưa trả lời"}`}
            aria-current={i === index ? "true" : undefined}
            className={`h-9 w-9 rounded-[var(--radius)] border font-display text-sm font-bold ${
              i === index
                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                : answers[i]
                  ? "border-[var(--green)] bg-[var(--green-soft)] text-[var(--green)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
            }`}
          >
            {i + 1}
          </button>
        ))}
      </div>
    </section>
  );
}

function PilesTab({
  subject,
  wrongCards,
  correctCards,
  statById,
  onStudyWrong,
}: {
  subject: SubjectInfo;
  wrongCards: GenericCard[];
  correctCards: GenericCard[];
  statById: Map<string, AnswerStat>;
  onStudyWrong: () => void;
}) {
  const [pile, setPile] = useState<"wrong" | "correct">("wrong");
  const [chapter, setChapter] = useState(0);
  const list = (pile === "wrong" ? wrongCards : correctCards).filter(
    (c) => chapter === 0 || c.chapter === chapter,
  );
  const chapterOptions = [
    ...new Set([...wrongCards, ...correctCards].map((c) => c.chapter)),
  ].sort((a, b) => a - b);

  return (
    <section aria-label={`Đống đúng sai ${subject.shortName}`} className="mt-4">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={pile === "wrong"}
          onClick={() => setPile("wrong")}
          className={`rounded-[var(--radius)] border px-4 py-3 font-display text-base font-bold ${
            pile === "wrong"
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
              : "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
          }`}
        >
          ✗ Câu sai ({wrongCards.length})
        </button>
        <button
          type="button"
          aria-pressed={pile === "correct"}
          onClick={() => setPile("correct")}
          className={`rounded-[var(--radius)] border px-4 py-3 font-display text-base font-bold ${
            pile === "correct"
              ? "border-[var(--green)] bg-[var(--green)] text-white"
              : "border-[var(--green)] bg-[var(--green-soft)] text-[var(--green)]"
          }`}
        >
          ✓ Câu đúng ({correctCards.length})
        </button>
      </div>
      {chapterOptions.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo chương">
          <Chip active={chapter === 0} onClick={() => setChapter(0)} label="Tất cả chương" />
          {chapterOptions.map((ch) => (
            <Chip
              key={ch}
              active={chapter === ch}
              onClick={() => setChapter(ch)}
              label={`Chương ${ch}`}
            />
          ))}
        </div>
      )}
      {pile === "wrong" && wrongCards.length > 0 && (
        <button
          type="button"
          onClick={onStudyWrong}
          className="mt-3 w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-display font-semibold text-[var(--on-accent)]"
        >
          Ôn lại đống câu sai ở tab Học (lọc ✗ Sai gần nhất)
        </button>
      )}
      {list.length === 0 ? (
        <p className="py-10 text-center text-[var(--dim)]">
          {pile === "wrong"
            ? "Chưa có câu sai nào trong đống này."
            : "Chưa có câu đúng nào trong đống này."}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {list.map((card) => {
            const stat = statById.get(card.id);
            return (
              <li
                key={card.id}
                className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <p className="text-[13px] font-semibold text-[var(--dim)]">
                  Chương {card.chapter} · {card.source}
                  {stat &&
                    ` · đúng ${stat.correctCount} lần · sai ${stat.wrongCount} lần`}
                </p>
                <QuestionText
                  text={card.question}
                  className="mt-1 font-display text-[16px] font-semibold leading-relaxed text-[var(--text)]"
                />
                <AnswerOptions
                  options={card.options.map((opt) => ({
                    letter: opt.letter,
                    text: opt.text,
                    value: opt.letter,
                  }))}
                  picked={stat?.lastPicked ?? null}
                  correctValue={card.correct[0] ?? ""}
                  revealed
                  onPick={() => undefined}
                />
                {card.note.trim() !== "" && (
                  <p className="mt-3 whitespace-pre-wrap rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-3 py-2 text-[15px] leading-relaxed text-[var(--text)]">
                    {card.note}
                  </p>
                )}
                <ExplanationBox
                  cardId={card.id}
                  slot="deck"
                  picked={stat?.lastPicked ?? null}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

interface ImportQuestion {
  chapter: number;
  question: string;
  options: { letter: string; text: string }[];
  correct: string;
  note: string;
  source?: string;
}

/** Accepts the documented JSON shape, plus common variants (options as a
 *  {A: "..."} map or plain string array, correct as "A" or full text). */
function parseImport(raw: string, defaultChapter: number): ImportQuestion[] {
  const data: unknown = JSON.parse(raw);
  const arr: unknown[] = Array.isArray(data)
    ? data
    : Array.isArray((data as { questions?: unknown }).questions)
      ? ((data as { questions: unknown[] }).questions)
      : Array.isArray((data as { cards?: unknown }).cards)
        ? ((data as { cards: unknown[] }).cards)
        : [];
  if (arr.length === 0) {
    throw new Error(
      "Không thấy danh sách câu hỏi. JSON cần là mảng câu hỏi, hoặc { \"questions\": [...] }.",
    );
  }
  const letters = ["A", "B", "C", "D", "E", "F"];
  return arr.map((item, i) => {
    const q = item as Record<string, unknown>;
    const question = String(q.question ?? q.text ?? "").trim();
    if (!question) throw new Error(`Câu ${i + 1}: thiếu nội dung câu hỏi.`);
    let options: { letter: string; text: string }[] = [];
    if (Array.isArray(q.options)) {
      options = q.options.map((opt, j) => {
        if (typeof opt === "string") {
          return { letter: letters[j] ?? String(j + 1), text: opt.trim() };
        }
        const o = opt as Record<string, unknown>;
        return {
          letter: String(o.letter ?? letters[j] ?? j + 1).toUpperCase(),
          text: String(o.text ?? "").trim(),
        };
      });
    } else if (q.options && typeof q.options === "object") {
      options = Object.entries(q.options as Record<string, unknown>).map(
        ([letter, text]) => ({
          letter: letter.toUpperCase(),
          text: String(text).trim(),
        }),
      );
    }
    options = options.filter((o) => o.text !== "");
    if (options.length < 2) {
      throw new Error(`Câu ${i + 1}: cần ít nhất 2 đáp án.`);
    }
    let correct = "";
    const rawCorrect = q.correct ?? q.answer ?? q.correctAnswer;
    if (Array.isArray(rawCorrect)) correct = String(rawCorrect[0] ?? "");
    else if (rawCorrect !== undefined) correct = String(rawCorrect);
    correct = correct.trim();
    if (!options.some((o) => o.letter === correct.toUpperCase())) {
      const byText = options.find(
        (o) => fold(o.text) === fold(correct),
      );
      if (byText) correct = byText.letter;
      else {
        throw new Error(
          `Câu ${i + 1}: đáp án đúng "${correct}" không khớp lựa chọn nào.`,
        );
      }
    }
    const chapterNum = Number(q.chapter ?? defaultChapter);
    return {
      chapter:
        Number.isInteger(chapterNum) && chapterNum >= 1 && chapterNum <= 50
          ? chapterNum
          : defaultChapter,
      question,
      options,
      correct: correct.toUpperCase(),
      note: String(q.note ?? q.explanation ?? ""),
      source:
        typeof q.source === "string" && q.source.trim()
          ? q.source.trim()
          : undefined,
    };
  });
}

function ImportTab({
  subject,
  cardCount,
  onImported,
}: {
  subject: SubjectInfo;
  cardCount: number;
  onImported: () => void;
}) {
  const [sourceLabel, setSourceLabel] = useState("");
  const [defaultChapter, setDefaultChapter] = useState(1);
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // Thêm từng câu bằng tay.
  const [oneChapter, setOneChapter] = useState(1);
  const [oneQuestion, setOneQuestion] = useState("");
  const [oneOptions, setOneOptions] = useState(["", "", "", ""]);
  const [oneCorrect, setOneCorrect] = useState("A");
  const [oneNote, setOneNote] = useState("");

  const importMutation = useMutation({
    mutationFn: (questions: ImportQuestion[]) =>
      api.importQuestions({
        subjectId: subject.id,
        sourceLabel: sourceLabel.trim() || `Đề cương ${subject.shortName}`,
        questions,
      }),
    onSuccess: (res) => {
      setError(null);
      setDone(
        `Đã nạp ${res.inserted} câu vào môn ${subject.shortName}. Qua tab Học để ôn ngay.`,
      );
      setRaw("");
      onImported();
    },
    onError: (e) =>
      setError(
        e instanceof Error
          ? e.message
          : "Nạp câu hỏi chưa được. Kiểm tra lại dữ liệu rồi thử lại.",
      ),
  });

  function submitJson() {
    setDone(null);
    try {
      const questions = parseImport(raw, defaultChapter);
      importMutation.mutate(questions);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "JSON chưa đúng định dạng. Kiểm tra lại rồi nạp tiếp.",
      );
    }
  }

  function submitOne() {
    setDone(null);
    const letters = ["A", "B", "C", "D"];
    const options = oneOptions
      .map((text, i) => ({ letter: letters[i] ?? "A", text: text.trim() }))
      .filter((o) => o.text !== "");
    if (!oneQuestion.trim()) {
      setError("Chưa nhập nội dung câu hỏi.");
      return;
    }
    if (options.length < 2) {
      setError("Cần ít nhất 2 đáp án có nội dung.");
      return;
    }
    if (!options.some((o) => o.letter === oneCorrect)) {
      setError("Đáp án đúng đang trỏ vào ô trống. Chọn lại đáp án đúng.");
      return;
    }
    importMutation.mutate(
      [
        {
          chapter: oneChapter,
          question: oneQuestion.trim(),
          options,
          correct: oneCorrect,
          note: oneNote.trim(),
        },
      ],
      {
        onSuccess: () => {
          setOneQuestion("");
          setOneOptions(["", "", "", ""]);
          setOneCorrect("A");
          setOneNote("");
        },
      },
    );
  }

  const inputCls =
    "w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]";

  return (
    <section aria-label={`Nạp dữ liệu môn ${subject.shortName}`} className="mt-4">
      <p className="font-display text-lg font-bold text-[var(--text)]">
        Nạp câu hỏi cho {subject.name}
      </p>
      <p className="mt-1 text-[15px] leading-relaxed text-[var(--dim)]">
        {cardCount === 0
          ? "Môn này chưa có câu nào. "
          : `Môn này đang có ${cardCount} câu. `}
        Dán dữ liệu câu hỏi của mình (JSON) hoặc thêm từng câu bên dưới.
        Câu nạp vào sẽ học/thi/ôn đúng-sai được ngay, tiến độ lưu theo
        môn và chương.
      </p>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
        <div>
          <label htmlFor="import-source" className="text-sm font-semibold text-[var(--text)]">
            Tên nguồn / bộ đề
          </label>
          <input
            id="import-source"
            value={sourceLabel}
            onChange={(e) => setSourceLabel(e.target.value)}
            placeholder={`Ví dụ: Đề cương ${subject.shortName} HK2`}
                        className={`${inputCls} mt-1`}
          />
        </div>
        <div>
          <label htmlFor="import-chapter" className="text-sm font-semibold text-[var(--text)]">
            Chương mặc định
          </label>
          <input
            id="import-chapter"
            type="number"
            min={1}
            max={50}
            value={defaultChapter}
            onChange={(e) =>
              setDefaultChapter(
                Math.min(50, Math.max(1, Number(e.target.value) || 1)),
              )
            }
            className={`${inputCls} mt-1`}
          />
        </div>
      </div>

      <label htmlFor="import-json" className="mt-4 block text-sm font-semibold text-[var(--text)]">
        Dán JSON câu hỏi
      </label>
      <textarea
        id="import-json"
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        rows={8}
        placeholder={
          '[\n  {\n    "chapter": 1,\n    "question": "Nội dung câu hỏi…",\n    "options": [\n      {"letter": "A", "text": "Đáp án A…"},\n      {"letter": "B", "text": "Đáp án B…"},\n      {"letter": "C", "text": "Đáp án C…"},\n      {"letter": "D", "text": "Đáp án D…"}\n    ],\n    "correct": "A",\n    "note": "Giải thích ngắn (không bắt buộc)"\n  }\n]'
        }
        className={`${inputCls} mt-1 font-mono text-sm`}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={importMutation.isPending || raw.trim() === ""}
          onClick={submitJson}
          className="rounded-[var(--radius)] bg-[var(--accent)] px-5 py-2.5 font-display font-semibold text-[var(--on-accent)] disabled:opacity-40"
        >
          {importMutation.isPending ? "Đang nạp…" : "Nạp JSON vào môn"}
        </button>
        <label className="cursor-pointer rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-medium text-[var(--text)]">
          Chọn file .json
          <input
            type="file"
            accept=".json,application/json"
            aria-label="Chọn file JSON câu hỏi"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void file.text().then((text) => setRaw(text));
            }}
          />
        </label>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-[var(--dim)]">
        Định dạng nhận được: mảng câu hỏi hoặc {"{ \"questions\": [...] }"}. Mỗi
        câu gồm chapter, question, options (mảng {"{letter, text}"}, mảng chữ,
        hoặc {"{A: \"...\", B: \"...\"}"}), correct là chữ cái đáp án đúng,
        note là giải thích (không bắt buộc).
      </p>

      {error && (
        <p role="alert" className="mt-3 rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-2.5 text-[15px] font-medium text-[var(--accent)]">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="mt-3 rounded-[var(--radius)] border border-[var(--green)] bg-[var(--green-soft)] px-4 py-2.5 text-[15px] font-medium text-[var(--green)]">
          {done}
        </p>
      )}

      <h3 className="mt-7 font-display text-base font-bold text-[var(--text)]">
        Thêm từng câu bằng tay
      </h3>
      <div className="mt-3 space-y-3">
        <div className="grid grid-cols-[120px_1fr] gap-3">
          <div>
            <label htmlFor="one-chapter" className="text-sm font-semibold text-[var(--text)]">
              Chương
            </label>
            <input
              id="one-chapter"
              type="number"
              min={1}
              max={50}
              value={oneChapter}
              onChange={(e) =>
                setOneChapter(
                  Math.min(50, Math.max(1, Number(e.target.value) || 1)),
                )
              }
              className={`${inputCls} mt-1`}
            />
          </div>
          <div>
            <label htmlFor="one-correct" className="text-sm font-semibold text-[var(--text)]">
              Đáp án đúng
            </label>
            <select
              id="one-correct"
              value={oneCorrect}
              onChange={(e) => setOneCorrect(e.target.value)}
              className={`${inputCls} mt-1`}
            >
              {["A", "B", "C", "D"].map((letter) => (
                <option key={letter} value={letter}>
                  {letter}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="one-question" className="text-sm font-semibold text-[var(--text)]">
            Câu hỏi
          </label>
          <textarea
            id="one-question"
            value={oneQuestion}
            onChange={(e) => setOneQuestion(e.target.value)}
            rows={2}
            className={`${inputCls} mt-1`}
          />
        </div>
        {["A", "B", "C", "D"].map((letter, i) => (
          <div key={letter}>
            <label htmlFor={`one-option-${letter}`} className="text-sm font-semibold text-[var(--text)]">
              Đáp án {letter}
            </label>
            <input
              id={`one-option-${letter}`}
              value={oneOptions[i] ?? ""}
              onChange={(e) =>
                setOneOptions((prev) =>
                  prev.map((v, j) => (j === i ? e.target.value : v)),
                )
              }
              className={`${inputCls} mt-1`}
            />
          </div>
        ))}
        <div>
          <label htmlFor="one-note" className="text-sm font-semibold text-[var(--text)]">
            Giải thích / lưu ý (không bắt buộc)
          </label>
          <textarea
            id="one-note"
            value={oneNote}
            onChange={(e) => setOneNote(e.target.value)}
            rows={2}
            className={`${inputCls} mt-1`}
          />
        </div>
        <button
          type="button"
          disabled={importMutation.isPending}
          onClick={submitOne}
          className="w-full rounded-[var(--radius)] border border-[var(--accent)] px-4 py-2.5 font-display font-semibold text-[var(--accent)] disabled:opacity-40"
        >
          Thêm câu này vào môn {subject.shortName}
        </button>
      </div>
    </section>
  );
}
