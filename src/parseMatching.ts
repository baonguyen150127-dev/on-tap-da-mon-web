// Matching ("ghép cột") questions store their two columns run together in
// one string: "… Cột A 1. … 2. … Cột B a. … b. …". This splits that back
// into a table so it can be rendered as one. Returns null for any question
// that does not match the pattern cleanly (caller renders plain text).

export interface MatchingItem {
  label: string; // "1", "2", … or "a", "b", …
  text: string;
}

export interface MatchingTable {
  intro: string;
  colA: MatchingItem[];
  colB: MatchingItem[];
}

/**
 * Split `text` at sequential markers "1. ", "2. ", … (or "a. ", "b. ", …).
 * Markers are searched in order, so periods inside an item's own text do
 * not split it. Requires at least two items and nothing before the first.
 */
function splitSequential(
  text: string,
  labels: string[],
): MatchingItem[] | null {
  const positions: number[] = [];
  let from = 0;
  for (const label of labels) {
    const re = new RegExp(`(^|\\s)${label}\\.\\s`, "g");
    re.lastIndex = from;
    const m = re.exec(text);
    if (!m) break;
    positions.push(m.index + (m[1]?.length ?? 0));
    from = m.index + m[0].length;
  }
  if (positions.length < 2) return null;
  const first = positions[0] ?? 0;
  if (text.slice(0, first).trim() !== "") return null;
  const items: MatchingItem[] = [];
  for (let i = 0; i < positions.length; i++) {
    const start = positions[i] ?? 0;
    const end = positions[i + 1] ?? text.length;
    const seg = text.slice(start, end).trim();
    const dot = seg.indexOf(".");
    const label = seg.slice(0, dot);
    const body = seg.slice(dot + 1).trim();
    if (!label || !body) return null;
    items.push({ label, text: body });
  }
  return items;
}

export function parseMatchingTable(question: string): MatchingTable | null {
  const aMatch = /Cột A\s*:?\s*/.exec(question);
  if (!aMatch) return null;
  const afterA = question.slice(aMatch.index + aMatch[0].length);
  const bMatch = /Cột B\s*:?\s*/.exec(afterA);
  if (!bMatch) return null;

  const intro = question.slice(0, aMatch.index).trim();
  const colAText = afterA.slice(0, bMatch.index).trim();
  const colBText = afterA.slice(bMatch.index + bMatch[0].length).trim();

  const colA = splitSequential(
    colAText,
    ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
  );
  const colB = splitSequential(
    colBText,
    ["a", "b", "c", "d", "e", "f", "g", "h"],
  );
  if (!colA || !colB) return null;
  return { intro, colA, colB };
}
