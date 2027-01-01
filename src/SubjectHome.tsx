// Trang môn học kiểu danh sách bài tập: tiêu đề môn, dòng thống kê,
// mô tả ngắn, rồi thẻ bài tập theo chương và theo bộ đề — bấm thẻ là
// vào học/thi ngay. Dùng chung cho TTHCM, LSĐ, KTCT và môn thêm sau này;
// môn chưa có dữ liệu hiện trạng thái trống + nút nạp câu hỏi.

export interface SubjectInfo {
  id: string;
  name: string;
  shortName: string;
  description: string;
  cardCount: number;
  chapterCount: number;
  knownCount: number;
  wrongCount: number;
  correctCount: number;
  extraSets: { label: string; count: number }[];
}

export interface ChapterSummary {
  chapter: number;
  total: number;
  known: number;
}

export function SubjectHeader({ subject }: { subject: SubjectInfo }) {
  const totalQuestions =
    subject.cardCount +
    subject.extraSets.reduce((n, s) => n + s.count, 0);
  return (
    <header className="mt-4">
      <h1 className="font-display text-[26px] font-extrabold leading-tight text-[var(--text)]">
        Trắc nghiệm {subject.name}
      </h1>
      <p className="mt-1.5 text-sm font-medium text-[var(--dim)]">
        {totalQuestions > 0 ? (
          <>
            {totalQuestions} câu hỏi
            {subject.chapterCount > 0 &&
              ` • ${subject.chapterCount} chương`}
            {subject.extraSets.length > 0 &&
              ` • ${subject.extraSets.length + 1} bộ đề`}
            {subject.knownCount > 0 &&
              ` • đã thuộc ${subject.knownCount}/${subject.cardCount}`}
          </>
        ) : (
          "Chưa có dữ liệu • sẵn sàng nạp câu hỏi"
        )}
      </p>
      {subject.description && (
        <p className="mt-2 text-[15px] leading-relaxed text-[var(--dim)]">
          {subject.description}
        </p>
      )}
    </header>
  );
}

export function ChapterCards({
  chapters,
  onStudy,
  onExam,
}: {
  chapters: ChapterSummary[];
  onStudy: (chapter: number) => void;
  onExam?: (chapter: number) => void;
}) {
  if (chapters.length === 0) return null;
  return (
    <section aria-label="Bài tập theo chương" className="mt-6">
      <h2 className="font-display text-lg font-bold text-[var(--text)]">
        Bài tập theo chương
      </h2>
      <ul className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {chapters.map((ch) => (
          <li
            key={ch.chapter}
            className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
          >
            <div className="flex items-baseline justify-between gap-2">
              <p className="font-display text-base font-bold text-[var(--text)]">
                Chương {ch.chapter}
              </p>
              <p className="text-sm text-[var(--dim)]">{ch.total} câu</p>
            </div>
            <div
              className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-alt)]"
              role="progressbar"
              aria-valuenow={ch.known}
              aria-valuemin={0}
              aria-valuemax={ch.total}
              aria-label={`Chương ${ch.chapter}: đã thuộc ${ch.known} trên ${ch.total} câu`}
            >
              <div
                className="h-full rounded-full bg-[var(--green)]"
                style={{
                  width: ch.total > 0 ? `${(ch.known / ch.total) * 100}%` : "0%",
                }}
              />
            </div>
            <p className="mt-1.5 text-[13px] text-[var(--dim)]">
              Đã thuộc {ch.known}/{ch.total} câu
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => onStudy(ch.chapter)}
                aria-label={`Học flashcard chương ${ch.chapter}`}
                className="flex-1 rounded-[var(--radius)] bg-[var(--accent)] px-3 py-3.5 font-display text-base font-semibold text-[var(--on-accent)]"
              >
                Học chương {ch.chapter}
              </button>
              {onExam && (
                <button
                  type="button"
                  onClick={() => onExam(ch.chapter)}
                  aria-label={`Làm trắc nghiệm chương ${ch.chapter}`}
                  className="flex-1 rounded-[var(--radius)] border border-[var(--accent)] px-3 py-3.5 font-display text-base font-semibold text-[var(--accent)]"
                >
                  Thi chương {ch.chapter}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SetCards({
  sets,
  onOpen,
}: {
  sets: { label: string; count: number; hint: string }[];
  onOpen: (label: string) => void;
}) {
  if (sets.length === 0) return null;
  return (
    <section aria-label="Bộ đề" className="mt-6">
      <h2 className="font-display text-lg font-bold text-[var(--text)]">
        Bộ đề
      </h2>
      <ul className="mt-3 space-y-2.5">
        {sets.map((set) => (
          <li key={set.label}>
            <button
              type="button"
              onClick={() => onOpen(set.label)}
              aria-label={`Mở ${set.label}, ${set.count} câu`}
              className="flex w-full items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 text-left active:scale-[0.99]"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-display text-base font-bold text-[var(--text)]">
                  {set.label}
                </span>
                <span className="mt-0.5 block text-sm text-[var(--dim)]">
                  {set.hint}
                </span>
              </span>
              <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 font-display text-sm font-bold text-[var(--accent)]">
                {set.count} câu
              </span>
              <span aria-hidden="true" className="shrink-0 text-[var(--dim)]">
                →
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EmptySubject({
  subject,
  onImport,
}: {
  subject: SubjectInfo;
  onImport: () => void;
}) {
  return (
    <section
      aria-label={`Môn ${subject.shortName} chưa có dữ liệu`}
      className="mt-6 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 text-center"
    >
      <p className="font-display text-lg font-bold text-[var(--text)]">
        Môn {subject.shortName} chưa có dữ liệu
      </p>
      <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-[var(--dim)]">
        Khung ôn tập đã sẵn sàng: flashcard chấm đúng/sai ngay, trắc nghiệm
        chấm điểm, đống đúng/sai và tiến độ theo chương. Khi có đề cương{" "}
        {subject.name}, nạp câu hỏi vào là học được ngay — không cần sửa code.
      </p>
      <button
        type="button"
        onClick={onImport}
        className="mt-4 rounded-[var(--radius)] bg-[var(--accent)] px-5 py-2.5 font-display text-base font-semibold text-[var(--on-accent)]"
      >
        Nạp câu hỏi cho {subject.shortName}
      </button>
    </section>
  );
}
