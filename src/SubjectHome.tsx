// Trang môn học kiểu danh sách đề trắc nghiệm: breadcrumb, tiêu đề môn,
// dòng thống kê đề/câu/lượt đã làm, mô tả, tìm kiếm, lưới thẻ
// "Ôn tập theo chương" và "Đề trắc nghiệm" — mỗi thẻ có tên đề, môn,
// số câu, thời gian, tiến độ và nút Làm bài bấm vào là làm ngay.
// Chỉ học bố trí/thao tác của web danh sách đề, dữ liệu là của môn học.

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

export interface SetSummary {
  label: string;
  count: number;
  hint: string;
  minutes?: number;
}

function foldText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

export function SubjectHeader({
  subject,
  search,
  onSearch,
}: {
  subject: SubjectInfo;
  search: string;
  onSearch: (value: string) => void;
}) {
  const totalQuestions =
    subject.cardCount +
    subject.extraSets.reduce((n, s) => n + s.count, 0);
  const setCount = subject.chapterCount + subject.extraSets.length + 1;
  const doneCount = subject.correctCount + subject.wrongCount;
  return (
    <header className="pt-5">
      <nav aria-label="Đường dẫn" className="text-sm text-[var(--dim)]">
        <span>Trang chủ</span>
        <span aria-hidden="true" className="mx-1.5">›</span>
        <span>Danh sách bài tập</span>
        <span aria-hidden="true" className="mx-1.5">›</span>
        <span className="font-semibold text-[var(--accent)]">
          {subject.name}
        </span>
      </nav>
      <h1 className="mt-3 font-display text-[28px] font-extrabold leading-tight text-[var(--text)] sm:text-4xl">
        {totalQuestions > 0
          ? `${totalQuestions} câu trắc nghiệm môn ${subject.name} ôn tập`
          : `Trắc nghiệm môn ${subject.name} ôn tập`}
      </h1>
      <p className="mt-2 text-[15px] font-medium text-[var(--dim)]">
        {totalQuestions > 0 ? (
          <>
            {setCount} đề thi
            <span aria-hidden="true"> • </span>
            {totalQuestions} câu hỏi
            <span aria-hidden="true"> • </span>
            {doneCount} câu đã làm
            {subject.knownCount > 0 &&
              ` • đã thuộc ${subject.knownCount}/${subject.cardCount}`}
          </>
        ) : (
          "Chưa có dữ liệu • sẵn sàng nạp câu hỏi"
        )}
      </p>
      {subject.description && (
        <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-[var(--dim)]">
          Bộ đề cương môn {subject.name} giúp ôn tập kèm đáp án và chấm
          điểm. {subject.description}
        </p>
      )}
      <div className="mt-5 max-w-xl">
        <label htmlFor="home-search" className="sr-only">
          Tìm kiếm đề thi hoặc bài tập
        </label>
        <input
          id="home-search"
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Tìm kiếm đề thi hoặc bài tập…"
          className="w-full rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-3 text-base text-[var(--text)] shadow-sm placeholder:text-[var(--dim)] focus:border-[var(--accent)] focus:outline-none"
        />
      </div>
    </header>
  );
}

function MetaRow({
  count,
  minutes,
  extra,
}: {
  count: number;
  minutes?: number;
  extra?: string;
}) {
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--dim)]">
      <span>{count} câu hỏi</span>
      {minutes ? <span>{minutes} phút</span> : null}
      {extra ? <span>{extra}</span> : null}
    </p>
  );
}

export function ChapterCards({
  subjectName,
  chapters,
  search,
  onStudy,
  onExam,
}: {
  subjectName: string;
  chapters: ChapterSummary[];
  search: string;
  onStudy: (chapter: number) => void;
  onExam?: (chapter: number) => void;
}) {
  const q = foldText(search.trim());
  const shown = chapters.filter(
    (ch) =>
      !q ||
      foldText(
        `chương ${ch.chapter} ${subjectName} thi thử trắc nghiệm ôn tập`,
      ).includes(q),
  );
  if (chapters.length === 0) return null;
  return (
    <section aria-label="Ôn tập theo chương" className="mt-8">
      <h2 className="font-display text-xl font-extrabold text-[var(--text)]">
        Ôn tập theo chương
      </h2>
      {shown.length === 0 ? (
        <p className="mt-3 text-[15px] text-[var(--dim)]">
          Không có chương nào khớp “{search}”.
        </p>
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((ch) => (
            <li
              key={ch.chapter}
              className="flex flex-col rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm transition hover:shadow-md"
            >
              <span className="w-fit rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[13px] font-bold text-[var(--accent)]">
                {subjectName}
              </span>
              <p className="mt-3 font-display text-[17px] font-bold leading-snug text-[var(--text)]">
                Thi thử trắc nghiệm ôn tập môn {subjectName} online –
                Chương {ch.chapter}
              </p>
              <MetaRow
                count={ch.total}
                minutes={Math.max(5, Math.round(ch.total * 1.25))}
                extra={`đã thuộc ${ch.known}/${ch.total}`}
              />
              <div
                className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-alt)]"
                role="progressbar"
                aria-valuenow={ch.known}
                aria-valuemin={0}
                aria-valuemax={ch.total}
                aria-label={`Chương ${ch.chapter}: đã thuộc ${ch.known} trên ${ch.total} câu`}
              >
                <div
                  className="h-full rounded-full bg-[var(--green)]"
                  style={{
                    width:
                      ch.total > 0 ? `${(ch.known / ch.total) * 100}%` : "0%",
                  }}
                />
              </div>
              <div className="mt-4 flex gap-2 pt-1 mt-auto">
                {onExam && (
                  <button
                    type="button"
                    onClick={() => onExam(ch.chapter)}
                    aria-label={`Làm bài trắc nghiệm chương ${ch.chapter}`}
                    className="flex-1 rounded-full bg-[var(--accent)] px-4 py-3 font-display text-base font-bold text-[var(--on-accent)] active:scale-[0.98]"
                  >
                    Làm bài
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onStudy(ch.chapter)}
                  aria-label={`Học flashcard chương ${ch.chapter}`}
                  className="flex-1 rounded-full border border-[var(--accent)] px-4 py-3 font-display text-base font-bold text-[var(--accent)] active:scale-[0.98]"
                >
                  Học thẻ
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function SetCards({
  subjectName,
  sets,
  search,
  onOpen,
}: {
  subjectName: string;
  sets: SetSummary[];
  search: string;
  onOpen: (label: string) => void;
}) {
  const q = foldText(search.trim());
  const shown = sets.filter(
    (set) => !q || foldText(`${set.label} ${set.hint}`).includes(q),
  );
  if (sets.length === 0) return null;
  return (
    <section aria-label={`Đề trắc nghiệm ${subjectName}`} className="mt-10">
      <h2 className="font-display text-xl font-extrabold text-[var(--text)]">
        Đề trắc nghiệm {subjectName}
      </h2>
      {shown.length === 0 ? (
        <p className="mt-3 text-[15px] text-[var(--dim)]">
          Không có đề nào khớp “{search}”.
        </p>
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((set) => (
            <li
              key={set.label}
              className="flex flex-col rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm transition hover:shadow-md"
            >
              <span className="w-fit rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[13px] font-bold text-[var(--accent)]">
                {subjectName}
              </span>
              <p className="mt-3 font-display text-[17px] font-bold leading-snug text-[var(--text)]">
                {set.label}
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
                {set.hint}
              </p>
              <MetaRow count={set.count} minutes={set.minutes} />
              <button
                type="button"
                onClick={() => onOpen(set.label)}
                aria-label={`Làm bài ${set.label}, ${set.count} câu`}
                className="mt-auto w-full rounded-full bg-[var(--accent)] px-4 py-3 pt-3 font-display text-base font-bold text-[var(--on-accent)] active:scale-[0.98] [margin-top:auto]"
                style={{ marginTop: "1rem" }}
              >
                Làm bài
              </button>
            </li>
          ))}
        </ul>
      )}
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
      className="mt-8 rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center shadow-sm"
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
        className="mt-4 rounded-full bg-[var(--accent)] px-6 py-3 font-display text-base font-bold text-[var(--on-accent)]"
      >
        Nạp câu hỏi cho {subject.shortName}
      </button>
    </section>
  );
}
