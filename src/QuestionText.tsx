import { parseMatchingTable } from "./parseMatching";

/**
 * Renders a question. Matching ("ghép cột") questions become a real
 * two-column table (Cột A | Cột B) instead of one run-on paragraph;
 * every other question renders as plain text with the given class.
 */
export function QuestionText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const table = parseMatchingTable(text);
  if (!table) {
    return <p className={`whitespace-pre-wrap ${className ?? ""}`}>{text}</p>;
  }
  const rows = Math.max(table.colA.length, table.colB.length);
  return (
    <div>
      {table.intro && (
        <p className={`whitespace-pre-wrap ${className ?? ""}`}>
          {table.intro}
        </p>
      )}
      <table className="mt-3 w-full border-collapse overflow-hidden rounded-[var(--radius)] text-[14px] leading-relaxed text-[var(--text)]">
        <thead>
          <tr>
            <th
              scope="col"
              className="w-1/2 border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-2 text-left font-display font-bold"
            >
              Cột A
            </th>
            <th
              scope="col"
              className="w-1/2 border border-[var(--border)] bg-[var(--surface-alt)] px-2.5 py-2 text-left font-display font-bold"
            >
              Cột B
            </th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, i) => {
            const a = table.colA[i];
            const b = table.colB[i];
            return (
              <tr key={i}>
                <td className="border border-[var(--border)] px-2.5 py-2 align-top">
                  {a && (
                    <>
                      <span className="font-display font-bold text-[var(--accent)]">
                        {a.label}.{" "}
                      </span>
                      {a.text}
                    </>
                  )}
                </td>
                <td className="border border-[var(--border)] px-2.5 py-2 align-top">
                  {b && (
                    <>
                      <span className="font-display font-bold text-[var(--accent)]">
                        {b.label}.{" "}
                      </span>
                      {b.text}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
