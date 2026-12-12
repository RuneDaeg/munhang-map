// Rows store text only at the upper-left anchor of a merged rectangle.
// Coordinates are zero-based internally and one-based in the editable table.
export type TableSpan = { row: number; column: number; rowSpan: number; colSpan: number };

export function tableCellOwners(rows: string[][], spans: TableSpan[] = []): TableSpan[][] {
  const owners = rows.map((row, r) => row.map((_value, c) => ({ row: r, column: c, rowSpan: 1, colSpan: 1 })));
  for (const span of spans) {
    for (let r = span.row; r < span.row + span.rowSpan; r++)
      for (let c = span.column; c < span.column + span.colSpan; c++) owners[r][c] = span;
  }
  return owners;
}

export function validTableSpans(value: unknown, rows: string[][]): value is TableSpan[] {
  if (!Array.isArray(value) || !rows.length || value.length > rows.length * rows[0].length) return false;
  const occupied = new Set<number>();
  const columns = rows[0].length;
  for (const span of value) {
    if (span === null || typeof span !== 'object') return false;
    const { row, column, rowSpan, colSpan } = span;
    if (![row,column,rowSpan,colSpan].every(Number.isSafeInteger) ||
      row < 0 || column < 0 || rowSpan < 1 || colSpan < 1 || rowSpan * colSpan < 2 ||
      row + rowSpan > rows.length || column + colSpan > columns) return false;
    for (let r = row; r < row + rowSpan; r++) {
      for (let c = column; c < column + colSpan; c++) {
        const index = r * columns + c;
        if (occupied.has(index) || ((r !== row || c !== column) && rows[r][c] !== '')) return false;
        occupied.add(index);
      }
    }
  }
  return true;
}

export function formatTableSpans(spans: TableSpan[]): string {
  const sorted = [...spans].sort((a,b) => a.row - b.row || a.column - b.column);
  return '@spans ' + sorted.map(s => `${s.row + 1},${s.column + 1}:${s.rowSpan}x${s.colSpan}`).join(' ');
}

export function parseTableSpans(line: string, rows: string[][]): TableSpan[] | undefined {
  const tokens = line.split(/\s+/);
  if (tokens.shift() !== '@spans' || !tokens.length || tokens.length > rows.length * rows[0].length) return;
  const spans: TableSpan[] = [];
  for (const token of tokens) {
    const match = token.match(/^(\d+),(\d+):(\d+)x(\d+)$/);
    if (!match) return;
    spans.push({ row: Number(match[1]) - 1, column: Number(match[2]) - 1, rowSpan: Number(match[3]), colSpan: Number(match[4]) });
  }
  return validTableSpans(spans, rows) ? spans : undefined;
}
