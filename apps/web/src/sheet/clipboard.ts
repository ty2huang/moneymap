// The quoting that Excel and Google Sheets use for tab-separated text.
export const formatCells = (rows: readonly (readonly string[])[]): string =>
  rows
    .map((cells) =>
      cells
        .map((text) => (/^"|[\t\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text))
        .join("\t"),
    )
    .join("\n");

export function parseCells(text: string): string[][] {
  const rows = [[""]];
  const add = (s: string) => {
    const row = rows.at(-1) ?? [];
    row[row.length - 1] += s;
  };
  const t = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  let isQuoted = false;
  let isStart = true;
  for (let i = 0; i < t.length; i++) {
    const ch = t.charAt(i);
    if (isQuoted) {
      if (ch !== '"') add(ch === "\n" ? " " : ch);
      else if (t[i + 1] === '"') {
        add('"');
        i++;
      } else isQuoted = false;
    } else if (ch === '"' && isStart) isQuoted = true;
    else if (ch === "\t") {
      rows.at(-1)?.push("");
      isStart = true;
      continue;
    } else if (ch === "\n") {
      rows.push([""]);
      isStart = true;
      continue;
    } else add(ch);
    isStart = false;
  }
  return rows;
}
