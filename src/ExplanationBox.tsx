import { useMutation } from "@tanstack/react-query";
import { api } from "./api";

// "Giải thích sao đúng / sao sai": bấm mới tải (lần đầu chờ sinh giải
// thích, sau đó server cache nên hiện ngay). Giải thích dựa trên đáp án
// đúng đã verified của câu hỏi.
export function ExplanationBox({
  cardId,
  slot,
  picked,
}: {
  cardId: string;
  slot: "deck" | "faculty87" | "exam40" | "deche40";
  picked: string | null;
}) {
  const explain = useMutation({
    mutationFn: () => api.explainAnswer({ cardId, slot, picked }),
  });

  if (!explain.data) {
    return (
      <div className="mt-3">
        <button
          type="button"
          disabled={explain.isPending}
          onClick={() => explain.mutate()}
          className="w-full rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-4 py-2.5 font-display text-[15px] font-bold text-[var(--text)] disabled:opacity-60"
        >
          {explain.isPending
            ? "Đang giải thích… chờ vài giây"
            : "💡 Giải thích sao đúng / sao sai"}
        </button>
        {explain.isError && (
          <p role="alert" className="mt-2 text-sm text-[var(--accent)]">
            Chưa giải thích được. Kiểm tra kết nối rồi bấm lại.
          </p>
        )}
      </div>
    );
  }

  const { correctReason, pickedReason, tip, pickedCorrect } = explain.data;
  return (
    <div className="mt-3 space-y-2.5 rounded-[var(--radius)] border border-[var(--gold)] bg-[var(--gold-soft)] px-4 py-3 text-left">
      <div>
        <p className="font-display text-sm font-bold text-[var(--green)]">
          ✓ Vì sao đáp án đúng
        </p>
        <p className="mt-0.5 whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--text)]">
          {correctReason}
        </p>
      </div>
      <div>
        <p
          className={`font-display text-sm font-bold ${
            pickedCorrect ? "text-[var(--green)]" : "text-[var(--accent)]"
          }`}
        >
          {picked === null
            ? "○ Câu này bro bỏ trống — cách nhận ra đáp án"
            : pickedCorrect
              ? "✓ Vì sao bro chọn đúng (và bẫy ở đáp án khác)"
              : "✗ Vì sao lựa chọn của bro sai"}
        </p>
        <p className="mt-0.5 whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--text)]">
          {pickedReason}
        </p>
      </div>
      <div>
        <p className="font-display text-sm font-bold text-[var(--gold)]">
          Mẹo nhớ
        </p>
        <p className="mt-0.5 whitespace-pre-wrap text-[15px] leading-relaxed text-[var(--text)]">
          {tip}
        </p>
      </div>
    </div>
  );
}
