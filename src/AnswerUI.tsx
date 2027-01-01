// Báo đúng/sai dùng chung một kiểu ở mọi nơi: Học chương, cả hai slot
// Ôn thi (524 thẻ / 87 câu khoa) và vòng Ôn lại. Trước đây mỗi nơi tự
// render một kiểu (ô đếm khác thứ tự/nhãn, dòng báo khác chữ, màu đáp án
// lệch nhau) nên nhìn không đồng nhất.

export function ScoreTally({
  correct,
  wrong,
  rest,
  restLabel,
  correctLabel = "✓ Câu đúng",
  wrongLabel = "✗ Câu sai",
  onCorrect,
  onWrong,
  correctAriaLabel,
  wrongAriaLabel,
  className = "",
}: {
  correct: number;
  wrong: number;
  rest: number | string;
  restLabel: string;
  correctLabel?: string;
  wrongLabel?: string;
  onCorrect?: () => void;
  onWrong?: () => void;
  correctAriaLabel?: string;
  wrongAriaLabel?: string;
  className?: string;
}) {
  const box = (
    value: number | string,
    label: string,
    cls: string,
    onClick?: () => void,
    ariaLabel?: string,
  ) => {
    const inner = (
      <>
        <span className="block text-xl leading-none">{value}</span>
        <span className="mt-1 block text-[13px] leading-tight">{label}</span>
      </>
    );
    const boxCls = `rounded-[var(--radius)] border px-2 py-2 font-display font-bold ${cls}`;
    return onClick ? (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className={boxCls}
      >
        {inner}
      </button>
    ) : (
      <p className={boxCls}>{inner}</p>
    );
  };
  return (
    <div
      className={`grid grid-cols-3 gap-1.5 text-center ${className}`}
      role="status"
      aria-label={`Đúng ${correct}, sai ${wrong}, ${restLabel} ${rest}`}
    >
      {box(
        correct,
        onCorrect ? `${correctLabel} · coi lại` : correctLabel,
        "border-[var(--green)] bg-[var(--green-soft)] text-[var(--green)]",
        onCorrect,
        correctAriaLabel,
      )}
      {box(
        wrong,
        onWrong ? `${wrongLabel} · coi lại` : wrongLabel,
        "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]",
        onWrong,
        wrongAriaLabel,
      )}
      {box(
        rest,
        restLabel,
        "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]",
      )}
    </div>
  );
}

export function FeedbackBanner({
  correct,
  correctLetter,
  note,
}: {
  correct: boolean;
  correctLetter?: string;
  note?: string;
}) {
  return (
    <p
      role="status"
      className={`mt-4 rounded-[var(--radius)] border px-4 py-2.5 font-display text-base font-bold ${
        correct
          ? "border-[var(--green)] bg-[var(--green-soft)] text-[var(--green)]"
          : "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
      }`}
    >
      {correct
        ? "✓ Đúng rồi!"
        : correctLetter
          ? `✗ Sai rồi — đáp án đúng là ${correctLetter} (màu xanh).`
          : "✗ Sai rồi — đáp án đúng màu xanh."}
      {note && <span className="font-semibold"> {note}</span>}
    </p>
  );
}

export interface AnswerOption {
  letter: string;
  text: string;
  value: string;
}

export function AnswerOptions({
  options,
  picked,
  correctValue,
  revealed,
  onPick,
}: {
  options: AnswerOption[];
  picked: string | null;
  correctValue: string;
  revealed: boolean;
  onPick: (value: string) => void;
}) {
  return (
    <ul className="mt-4 space-y-2">
      {options.map((opt) => {
        const isPicked = picked === opt.value;
        const isCorrect = opt.value === correctValue;
        return (
          <li key={opt.letter}>
            <button
              type="button"
              disabled={revealed}
              aria-pressed={isPicked}
              onClick={() => onPick(opt.value)}
              className={`flex w-full items-start gap-2.5 rounded-[var(--radius)] border px-3 py-2.5 text-left text-[15px] leading-relaxed ${
                revealed && isCorrect
                  ? "border-[var(--green)] bg-[var(--green-soft)] text-[var(--text)]"
                  : revealed && isPicked
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]"
                    : revealed
                      ? "border-[var(--border)] text-[var(--dim)]"
                      : isPicked
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]"
                        : "border-[var(--border)] bg-[var(--bg)] text-[var(--text)]"
              }`}
            >
              <span
                className={`font-display font-bold ${
                  revealed && isCorrect
                    ? "text-[var(--green)]"
                    : revealed && !isPicked
                      ? "text-[var(--dim)]"
                      : "text-[var(--accent)]"
                }`}
              >
                {opt.letter}.
              </span>
              <span className="whitespace-pre-wrap">{opt.text}</span>
              {revealed && isCorrect && (
                <span className="ml-auto shrink-0 font-display text-sm font-bold text-[var(--green)]">
                  ✓ Đúng
                </span>
              )}
              {revealed && isPicked && !isCorrect && (
                <span className="ml-auto shrink-0 font-display text-sm font-bold text-[var(--accent)]">
                  ✗ Sai
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
