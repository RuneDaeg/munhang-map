import { joinPdfRow } from './pdf-source-formatting';

// Coordinates use the rendered viewport: origin at the top left, including rotation.
export type PageText = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  baseline?: number;
  /** Left edge of the immediately preceding PDF run within the same printed word. */
  continuationOfX?: number;
  equation?: boolean;
  fontName?: string;
  bold?: boolean;
  underline?: boolean;
  mathRole?: 'fractionBar' | 'radical' | 'vectorArrow';
  sourceBounds?: { x: number; y: number; width: number; height: number };
};
export type CaptureBox = [number, number, number, number];
type Line = PageText & { column: number };
type MaterialArea = { x: number; y: number; width: number; height: number };
type MaterialRule = { x1: number; y1: number; x2: number; y2: number };
export type PageMaterialGeometry = {
  rules?: readonly MaterialRule[];
  images?: readonly MaterialArea[];
};

/** Text-free picture margins and raster borders are still part of a question. */
function materialColumnBounds(
  left: number, right: number, top: number, bottom: number,
  hardLeft: number, hardRight: number, geometry?: PageMaterialGeometry,
) {
  const areas: MaterialArea[] = [...(geometry?.images ?? []),
    ...(geometry?.rules ?? [])
      // Horizontal painted edges carry the full border width. A lone vertical
      // page separator/ribbon is not evidence for widening a question capture.
      .filter(r => Math.abs(r.y2 - r.y1) < 0.7 && r.x2 - r.x1 > 5)
      .map(r => ({ x: r.x1, y: r.y1, width: r.x2 - r.x1, height: 0.1 })),
  ];
  for (const area of areas) {
    if (![area.x, area.y, area.width, area.height].every(Number.isFinite)
      || area.width <= 0 || area.height < 0 || area.y < top - 0.5
      || area.y + area.height > bottom + 0.5) continue;
    const end = area.x + area.width;
    // Do not let a full-page background or an adjacent-column image bridge the
    // measured gutter. Only material already substantially in this column owns it.
    if (area.x < hardLeft || end > hardRight
      || Math.min(end, right) - Math.max(area.x, left) < Math.min(area.width * 0.5, (right - left) * 0.25)) continue;
    left = Math.max(hardLeft, Math.min(left, area.x - 2));
    right = Math.min(hardRight, Math.max(right, end + 2));
  }
  return { left, right };
}

/** A booklet border encloses the headings as well as the material and answers.
 * Its ink must not turn an entire page into a 자료 box or prevent margin trimming. */
function bookletFrame(rules: readonly MaterialRule[], width: number, height: number, firstHeading: Line | undefined) {
  if (!firstHeading) return;
  const horizontals = rules.filter(r => Math.abs(r.y1 - r.y2) < 0.7 && r.x2 - r.x1 > width * 0.72);
  for (const top of horizontals) {
    if (top.y1 > firstHeading.y - 3 || top.y1 > height * 0.16 || firstHeading.y - top.y1 > height * 0.08) continue;
    const bottom = horizontals.find(r => r.y1 - top.y1 > height * 0.72
      && Math.abs(r.x1 - top.x1) < 2 && Math.abs(r.x2 - top.x2) < 2);
    if (!bottom) continue;
    const hasSide = (x: number) => rules.some(r => Math.abs(r.x2 - r.x1) < 0.7 && Math.abs(r.x1 - x) < 2
      && Math.abs(r.y1 - top.y1) < 2 && Math.abs(r.y2 - bottom.y1) < 2);
    if (hasSide(top.x1) && hasSide(top.x2) && firstHeading.x >= top.x1 + 3
      && firstHeading.x < top.x1 + (top.x2 - top.x1) * 0.2)
      return { left: top.x1 + 3, right: top.x2 - 3, top: top.y1 + 3, bottom: bottom.y1 - 3 };
  }
}

/** A verified page-number enclosure starts before its numeral glyphs. */
function footerFrameTop(footer: Line | undefined, width: number, rules: readonly MaterialRule[] = []) {
  if (!footer) return undefined;
  const horizontal = rules.filter(r => Math.abs(r.y2 - r.y1) < 0.7
    && r.x2 - r.x1 < width * 0.2 && r.x2 - r.x1 > footer.width
    && r.x1 <= footer.x && r.x2 >= footer.x + footer.width
    && Math.abs((r.x1 + r.x2) / 2 - width / 2) < width * 0.1);
  for (const top of horizontal.filter(r => r.y1 <= footer.y && r.y1 >= footer.y - Math.max(12, footer.height))) {
    const base = horizontal.find(r => r.y1 > footer.y + footer.height
      && r.y1 < footer.y + footer.height * 3
      && Math.abs(r.x1 - top.x1) < 1 && Math.abs(r.x2 - top.x2) < 1);
    if (!base) continue;
    // Rounded rectangle corners may leave up to three points between the straight
    // segments. Require both sides, not an arbitrary underline near a page number.
    const sideAt = (x: number) => rules.some(r => Math.abs(r.x2 - r.x1) < 0.7
      && Math.abs(r.x1 - x) <= 3 && Math.abs(r.y1 - top.y1) <= 3 && Math.abs(r.y2 - base.y1) <= 3);
    if (sideAt(top.x1) && sideAt(top.x2)) return top.y1 - 1;
  }
  return undefined;
}

/** Measure a continuous text-free gutter; question numbers are not required on both sides. */
export function measureColumnGutter(items: PageText[], width: number, height: number) {
  const heights = items.filter(i => i.height > 0).map(i => i.height).sort((a, b) => a - b);
  const bodyHeight = heights[Math.floor(heights.length / 2)] ?? 12;
  // Short questions may end in the top fifth of the page. Omitting them makes
  // spaces inside the neighbouring question look like the column gutter.
  // Exclude oversized masthead glyphs, which can span the otherwise empty gap.
  const body = items.filter(i => i.y > height * 0.1 && i.y < height * 0.88 && i.width > 0 && i.height <= Math.min(height * 0.08, bodyHeight * 1.8));
  const gaps: Array<{left:number;right:number}> = [];
  let start: number | undefined;
  const step = width / 500;
  for(let x=width*.4; x<=width*.6; x+=step){
    const occupied=body.some(i=>i.x < x+step/2 && i.x+i.width > x-step/2);
    if(!occupied && start===undefined) start=x;
    if((occupied || x+step>width*.6) && start!==undefined){gaps.push({left:start,right:x});start=undefined;}
  }
  return gaps.filter(g=>g.right-g.left>=width*.008
    && body.filter(i=>i.x+i.width<=g.left).length>=12
    && body.filter(i=>i.x>=g.right).length>=12)
    .sort((a,b)=>Math.abs((a.left+a.right)/2-width/2)-Math.abs((b.left+b.right)/2-width/2))[0];
}
export type PageLayout = {
  page: number;
  width: number;
  height: number;
  headerText: string;
  /** Source masthead, not a curriculum mapping inferred from question content. */
  sectionLabel?: string;
  bodyItems: PageText[];
  columns: Array<{
    left: number;
    right: number;
    top: number;
    bottom: number;
    lines: Line[];
  }>;
};
export type LocatedQuestion = {
  number: number;
  /** Printed number when an internally unique sequence spans repeated sections. */
  sourceQuestionNumber?: number;
  sectionLabel?: string;
  page: number;
  text: string;
  regions: Array<{ page: number; box: CaptureBox }>;
  warning?: string;
  sharedPassage?: { range: [number, number]; text: string; pages: number[] };
  sharedRegionCount?: number;
};

function linesFrom(items: PageText[], column: number): Line[] {
  const rows: Array<{ y: number; parts: PageText[] }> = [];
  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find(
      (row) =>
        Math.abs(row.y - item.y) <=
        Math.max(2.5, Math.min(item.height * 0.32, 4)),
    );
    if (row) row.parts.push(item);
    else rows.push({ y: item.y, parts: [item] });
  }
  return rows
    .map(({ parts }) => {
      parts.sort((a, b) => a.x - b.x);
      const x = Math.min(...parts.map((part) => part.x));
      const y = Math.min(...parts.map((part) => part.y));
      return {
        column,
        x,
        y,
        width: Math.max(...parts.map((part) => part.x + part.width)) - x,
        height: Math.max(...parts.map((part) => part.y + part.height)) - y,
        sourceBounds: {
          x: Math.min(...parts.map(p=>(p.sourceBounds ?? p).x)),
          y: Math.min(...parts.map(p=>(p.sourceBounds ?? p).y)),
          width: Math.max(...parts.map(p=>(p.sourceBounds ?? p).x+(p.sourceBounds ?? p).width))-Math.min(...parts.map(p=>(p.sourceBounds ?? p).x)),
          height: Math.max(...parts.map(p=>(p.sourceBounds ?? p).y+(p.sourceBounds ?? p).height))-Math.min(...parts.map(p=>(p.sourceBounds ?? p).y)),
        },
        text: joinPdfRow(parts)
          .replace(/\s+/g, ' ')
          .trim(),
      };
    })
    .sort((a, b) => a.y - b.y);
}

/** Parse a printed heading only at the beginning of a line, never an in-text reference. */
export function printedQuestionStart(text: string) {
  // The layout pass reads bare text, but structured paragraphs carry the
  // PDF author's <b>/<u> styling. Remove just the heading from both forms.
  const trimmed = text.trimStart();
  const style = trimmed.match(/^(?:<b>)?(?:<u>)?/)![0];
  const line = trimmed.slice(style.length);
  const match = line.match(/^(?:[[【〔［]\s*문\s*[제항]\s*(\d(?:\s*\d)?)\s*[】〕］\]]|(?:문[항제]\s*)?(\d{1,2})\s*[.)])/);
  if (!match) return null;
  const number = Number((match[1] ?? match[2]).replace(/\s/g, ''));
  let tail = line.slice(match[0].length);
  let remainingStyle = style;
  for (const tag of ['u', 'b']) {
    if (remainingStyle.endsWith(`<${tag}>`) && tail.startsWith(`</${tag}>`)) {
      tail = tail.slice(tag.length + 3);
      remainingStyle = remainingStyle.slice(0, -(tag.length + 2));
    }
  }
  // An unenclosed numeric prefix may instead be a measurement or point value.
  if (number < 1 || number > 80 || (match[2] && (/^\d/.test(tail) || /^\s*점(?:\s*[\])]|$)/.test(tail)))) return null;
  return { number, rest: remainingStyle + tail.trimStart() };
}

function questionStart(line: PageText) {
  return printedQuestionStart(line.text);
}

function mathSectionLabel(header: string) {
  const compact = header.replace(/\s+/g, '');
  const match = compact.match(/[（(](확률과통계|미적분|기하|공통)[）)]/)
    ?? compact.match(/수학영역(확률과통계|미적분|기하|공통)/);
  return match?.[1] === '확률과통계' ? '확률과 통계' : match?.[1];
}

export function layoutPage(
  items: PageText[],
  width: number,
  height: number,
  page: number,
  geometry?: PageMaterialGeometry,
): PageLayout {
  // Isolate a vertical subject ribbon outside the body. Do not remove arbitrary
  // one-character diagram labels inside a question or a continuation paragraph.
  const ribbonCandidates = items.filter(
    (i) =>
      i.x > width * 0.91 &&
      i.y > height * 0.1 && i.y < height * 0.95 &&
      i.width < i.height * 1.6 &&
      /^[가-힣ⅠⅡⅢIV]{1,3}$/.test(i.text.trim()),
  );
  const ribbons: PageText[] = [];
  for (const seed of ribbonCandidates) {
    const column = ribbonCandidates
      .filter((i) => Math.abs(i.x + i.width / 2 - seed.x - seed.width / 2) < 3)
      .sort((a, b) => a.y - b.y);
    if (
      column.length >= 3 &&
      /^(?:물리학|화학|생명과학|지구과학|통합과학|영어|국어)[ⅠⅡⅢIV]*$/.test(
        column.map((i) => i.text.trim()).join(''),
      )
    )
      ribbons.push(...column);
  }
  const excluded = new Set(ribbons);
  items = items.filter((i) => !excluded.has(i));
  const gutter = measureColumnGutter(items,width,height);
  const midpoint = gutter ? (gutter.left+gutter.right)/2 : width/2;
  // PDF producers may store "17", ".", and the stem as separate glyph runs.
  const detectionLines = [
    ...linesFrom(
      items.filter((item) => item.x < midpoint),
      0,
    ),
    ...linesFrom(
      items.filter((item) => item.x >= midpoint),
      1,
    ),
  ];
  const markers = detectionLines.filter(
    (item) =>
      questionStart(item) && item.y > height * 0.035 && item.y < height * 0.96,
  );
  const hasLeft = markers.some((item) => item.x < width * 0.23);
  const hasRight = markers.some(
    (item) => item.x > width * 0.43 && item.x < width * 0.7,
  );
  const spansCenter = items.some(
    (item) =>
      item.y > height * 0.22 &&
      item.x < width * 0.35 &&
      item.x + item.width > width * 0.65,
  );
  const leftBody = items
    .filter((item) => item.x < width * 0.3 && item.y > height * 0.2)
    .reduce((sum, item) => sum + item.text.length, 0);
  const twoColumns = Boolean(gutter) || ((hasLeft || leftBody > 40) && hasRight && !spansCenter);
  const allLines = linesFrom(items, 0);
  const firstQuestionY = markers.length
    ? Math.min(...markers.map((item) => item.y))
    : height * 0.2;
  // A masthead can be painted as paths/images, leaving just its page number in
  // the text layer. Use an observed full-width rule joined to the long column
  // divider to locate its bottom; do not interpret formula rows as a heading.
  const mastheadRule = geometry?.rules?.filter(r => Math.abs(r.y1-r.y2) < 0.7
    && r.x2-r.x1 > width * 0.65 && r.y1 > height * 0.05
    && r.y1 < Math.min(height * 0.25, firstQuestionY - 2)
    && geometry.rules?.some(v => Math.abs(v.x1-v.x2) < 0.7
      && v.x1 > width * 0.4 && v.x1 < width * 0.6
      && v.y2-v.y1 > height * 0.4 && v.y1 <= r.y1+2
      && v.y2 > r.y1+height*0.4))
    .sort((a,b)=>b.y1-a.y1)[0];
  const headerLimit = mastheadRule?.y1 ?? Math.min(height * 0.23, firstQuestionY - 2);
  const headerLines = allLines.filter((line) => line.y < headerLimit);
  const headerText = [...headerLines.map((line) => line.text),
    ...new Set(ribbons.length ? [ribbons.filter((r, i) => ribbons.indexOf(r) === i)
      .sort((a, b) => a.y - b.y).map(r => r.text).join('')] : [])].join('\n');
  // Repeated exam mastheads are excluded, while text continuing above the next
  // question stays in the body. Tall first-page headings may use more space.
  const masthead = headerLines.filter((line) =>
    /영\s*역|교시|학력평가|수능|모의평가|학년도|성명|수험\s*번호/.test(
      line.text,
    ),
  );
  const fallbackTop = masthead.length
    ? Math.min(
        firstQuestionY - 3,
        Math.max(...masthead.map((line) => line.y + line.height)) + 5,
      )
    : Math.min(height * 0.065, firstQuestionY - 3);
  const top = Math.max(fallbackTop, mastheadRule ? mastheadRule.y1 + 0.5 : 0);
  // Some booklets enclose both columns with a bottom rule and print a running
  // title below it. Match that furniture as a group, including raised page
  // numerals, so the rule does not become the last ink in every capture.
  const footerRule = twoColumns && mastheadRule ? geometry?.rules?.find(r => {
    if (r.y1 < height * 0.85 || Math.abs(r.y2-r.y1) >= 0.7 ||
        Math.abs(r.x1-mastheadRule.x1) > 3 || Math.abs(r.x2-mastheadRule.x2) > 3) return false;
    const below = allLines.filter(line => line.y >= r.y1);
    return below.length > 0 && below.every(line => line.y-r.y1 < height * 0.05 &&
      line.x >= width * 0.22 && line.x+line.width <= width * 0.78) &&
      /\d+면중|\d+쪽중/.test(below.map(line => line.text).join('').replace(/\s/g,''));
  }) : undefined;
  const footer = allLines.find(
    (line) =>
      line.y > height * 0.88 &&
      line.width < width * 0.2 &&
      Math.abs((line.x + line.width / 2) / width - 0.5) < 0.1 &&
      /^(?:페이지\s*)?\d{1,3}(?:\s*[/／]?\s*\d{1,3})?$/.test(line.text),
  );
  // Text-item height ends at the baseline; leave room for descenders in the
  // final choices while stopping before the centered footer glyphs.
  const bottom = Math.min(height * 0.96, footer ? footer.y - 2 : height, footerRule ? footerRule.y1 - 1 : height);
  const footerCaptureBottom = footerFrameTop(footer, width, geometry?.rules);
  const divider = twoColumns ? geometry?.rules?.filter(r => Math.abs(r.x2 - r.x1) < 0.7
    && r.y2 - r.y1 > height * 0.45
    && r.x1 > (gutter?.left ?? width * 0.46) && r.x1 < (gutter?.right ?? width * 0.54))
    .sort((a, b) => Math.abs(a.x1 - midpoint) - Math.abs(b.x1 - midpoint))[0] : undefined;
  const candidateFrame = !twoColumns ? bookletFrame(geometry?.rules ?? [], width, height, markers[0]) : undefined;
  const frame = candidateFrame && [...items.map(i => i.sourceBounds ?? i), ...(geometry?.images ?? [])].every(area => {
    // A picture or a text glyph continuing outside the border has priority over cropping.
    return area.y + area.height < top || area.y >= bottom || (area.x >= candidateFrame.left
      && area.x + area.width <= candidateFrame.right && area.y >= candidateFrame.top
      && area.y + area.height <= candidateFrame.bottom);
  }) ? candidateFrame : undefined;
  const divisions = twoColumns
    ? [
        [Math.max(0,Math.min(...items.filter(i=>i.x<midpoint&&i.y>top&&i.y<bottom).map(i=>i.x))-8), gutter ? gutter.left+2 : midpoint],
        [gutter ? gutter.right-2 : midpoint + width * 0.006, Math.min(width,Math.max(...items.filter(i=>i.x>=midpoint&&i.y>top&&i.y<bottom).map(i=>i.x+i.width))+8)],
      ]
    : [[frame?.left ?? width * 0.025, frame?.right ?? width * 0.975]];
  const bodyItems: PageText[] = [];
  const columns = divisions.map(([left, right], column) => {
    let content = items.filter(
      (i) =>
        i.y >= top &&
        i.y < bottom &&
        (!twoColumns || (column === 0 ? i.x < midpoint : i.x >= midpoint)),
    );
    const lines = linesFrom(content, column);
    const firstMarker = lines.findIndex(line => Boolean(questionStart(line)));
    const typeHeadings = lines.filter((line, index) => index < firstMarker
      && /^(?:5지선다형|단답형)$/.test(line.text.replace(/\s/g, '')));
    // These answer-mode titles belong to the section, not the preceding
    // question on another page/column. Keep nearby exponent-only rows intact.
    content = content.filter(i => !typeHeadings.some(line => i.y >= line.y-0.5
      && i.y+i.height <= line.y+line.height+0.5 && i.x >= line.x-0.5
      && i.x+i.width <= line.x+line.width+0.5));
    const closing = lines.find((line, index) => index === lines.length - 1 && index > firstMarker
      && line.y > height * 0.5 && /^(?:(?:제?\d+교시)?(?:문제|문항)(?:는|은)?여기까지입니다[.!。]?|[<〈]수고하셨습니다[.!。]?[>〉])$/.test(line.text.replace(/\s+/g, '')));
    const notice = closing ?? lines.find(
      (line, index) =>
        line.y > height * 0.75 &&
        /^[＊*]?\s*확인\s*사항\s*$/.test(line.text) &&
        lines
          .slice(index + 1, index + 4)
          .some((l) => /답안지.*(?:기입|표기|해당)/.test(l.text)),
    );
    const end = notice ? Math.min(bottom, notice.y - 8) : bottom;
    content = content.filter((i) => i.y < end);
    bodyItems.push(...content);
    // Keep text detection unchanged. Trim only the capture, and only if every
    // final body glyph (including descenders) remains above the footer frame.
    const captureEnd = footerCaptureBottom !== undefined
      && content.every(i => (i.sourceBounds ?? i).y + (i.sourceBounds ?? i).height + 1 < footerCaptureBottom)
      ? Math.min(end, footerCaptureBottom) : end;
    const materialBounds = materialColumnBounds(left, right, top, captureEnd,
      twoColumns && column === 1 ? Math.max(midpoint, divider?.x1 ?? midpoint) + 0.5 : frame?.left ?? 0,
      twoColumns && column === 0 ? Math.min(midpoint, divider?.x1 ?? midpoint) - 0.5 : frame?.right ?? width, geometry);
    return {
      ...materialBounds,
      top: Math.max(frame?.top ?? 0, top),
      bottom: Math.min(frame?.bottom ?? captureEnd, captureEnd),
      lines: linesFrom(content, column),
    };
  });
  return {
    page,
    width,
    height,
    headerText,
    sectionLabel: mathSectionLabel(headerText),
    bodyItems,
    columns,
  };
}

export function locateQuestions(pages: PageLayout[]): LocatedQuestion[] {
  const columns = pages.flatMap((page) =>
    page.columns.map((column) => ({ ...column, page })),
  );
  const starts = columns.flatMap((column, columnIndex) =>
    column.lines.flatMap((line, lineIndex) => {
      const start = questionStart(line);
      if (!start || line.x > column.left + (column.right - column.left) * 0.2)
        return [];
      return [{ ...start, columnIndex, lineIndex, line }];
    }),
  );
  if (!starts.length) {
    return pages.map((page) => ({
      number: page.page,
      page: page.page,
      text: page.columns
        .flatMap((column) => column.lines.map((line) => line.text))
        .join('\n'),
      regions: [{ page: page.page, box: [0, 0, 1, 1] as CaptureBox }],
      warning:
        '문항 번호를 찾지 못해 페이지 전체를 보존했습니다. 문항 경계를 확인해 주세요.',
    }));
  }
  // Local ascending order filters numbered lists. Printed numbers can restart
  // at 23 (elective booklets), not just 1; require a source masthead change.
  const accepted: typeof starts = [];
  for (const start of starts) {
    const previous = accepted.at(-1);
    const page = columns[start.columnIndex].page;
    const previousPage = previous ? columns[previous.columnIndex].page : undefined;
    const changedSection = page.page !== previousPage?.page && page.sectionLabel
      && page.sectionLabel !== previousPage?.sectionLabel;
    if (
      !previous ||
      start.number > previous.number ||
      changedSection ||
      (start.number === 1 &&
        columns[start.columnIndex].page.page !==
          columns[previous.columnIndex].page.page)
    )
      accepted.push(start);
  }
  const repeatedNumbers = new Set(accepted.map(s=>s.number)).size !== accepted.length;
  let sectionIndex = 0;
  const sectionIndices = new Map(accepted.map((start,index)=>{
    const previous = accepted[index-1];
    const page = columns[start.columnIndex].page;
    const prior = previous ? columns[previous.columnIndex].page : undefined;
    if (previous && page.page !== prior?.page && (start.number <= previous.number
      || (page.sectionLabel && page.sectionLabel !== prior?.sectionLabel))) sectionIndex++;
    return [start,sectionIndex] as const;
  }));
  // Register passage regions once for the whole document. Each question keeps
  // its own assessment region; proximity or a one-page lookback is not ownership.
  const passages = columns.flatMap((column, ci) => column.lines.flatMap((line, li) => {
    const range = sharedRange(line.text);
    if (!range) return [];
    const first = accepted.find(s => s.columnIndex > ci || (s.columnIndex === ci && s.lineIndex > li));
    if (!first || first.number < range[0] || first.number > range[1]) return [];
    const regions: LocatedQuestion['regions'] = [], lines: string[] = [];
    for (let index = ci; index <= first.columnIndex; index++) {
      const part = columns[index];
      const from = index === ci ? li : 0;
      const to = index === first.columnIndex ? first.lineIndex : part.lines.length;
      if (to <= from) continue;
      const top = index === ci ? Math.max(part.top, part.lines[from].y - 4) : part.top;
      const bottom = index === first.columnIndex ? first.line.y - 5 : part.bottom;
      if (bottom <= top) continue;
      regions.push({page:part.page.page,box:[part.left/part.page.width,top/part.page.height,
        (part.right-part.left)/part.page.width,(bottom-top)/part.page.height]});
      lines.push(...part.lines.slice(from,to).map(l=>l.text));
    }
    return [{ci,li,range,regions,sectionIndex:sectionIndices.get(first),text:lines.join('\n'),pages:[...new Set(regions.map(r=>r.page))]}];
  }));
  return accepted.map((start, index) => {
    const next = accepted[index + 1];
    const regions: LocatedQuestion['regions'] = [];
    const text: string[] = [];
    const lastColumn = next?.columnIndex ?? columns.length - 1;
    // Include the complete source bounds of tall formulas on the number row.
    // Nearby mathematical-only rows above it are part of that first formula,
    // not the tail of the preceding question (e.g. a radical roof).
    const startTop = (s: typeof start) => {
      const col=columns[s.columnIndex], h=s.line.height;
      const near=col.lines.slice(0,s.lineIndex).filter(l=>l.y>s.line.y-Math.max(24,h*2.4)
        && !/[가-힣①②③④⑤]/.test(l.text) && /[0-9A-Za-z√─$Σ⎧⎨⎩]/.test(l.text)
        && l.x>col.left+12 && l.x<col.left+(col.right-col.left)*.6);
      return Math.max(col.top,Math.min(s.line.sourceBounds?.y ?? s.line.y,...near.map(l=>l.sourceBounds?.y??l.y))-4);
    };
    for (let ci = start.columnIndex; ci <= lastColumn; ci += 1) {
      const column = columns[ci];
      const from = ci === start.columnIndex ? Math.max(0,column.lines.findIndex(l=>l.y>=startTop(start))) : 0;
      const to =
        ci === next?.columnIndex ? Math.max(0,column.lines.findIndex(l=>l.y>=startTop(next))) : column.lines.length;
      if (to <= from) continue;
      const lines = column.lines.slice(from, to);
      const top =
        ci === start.columnIndex
          ? startTop(start)
          : column.top;
      // Stop before a shared passage belonging to the following question group.
      const nextPassage = next
        ? lines.findIndex((line) => sharedRange(line.text)?.[0] === next.number)
        : -1;
      const endLine =
        nextPassage >= 0
          ? lines[nextPassage]
          : ci === next?.columnIndex
            ? next.line
            : undefined;
      const relevant = nextPassage >= 0 ? lines.slice(0, nextPassage) : lines;
      if (!relevant.length) { if(nextPassage>=0) break; continue; }
      const lastBottom = Math.max(
        ...relevant.map((line) => line.y + line.height),
      );
      const bottom = endLine
        ? Math.min(endLine.y, ci===next?.columnIndex && nextPassage<0 ? startTop(next) : endLine.y) - Math.max(0, Math.min(2, (endLine.y - lastBottom) / 2))
        : column.bottom;
      if (bottom <= top) continue;
      regions.push({
        page: column.page.page,
        box: [
          column.left / column.page.width,
          top / column.page.height,
          (column.right - column.left) / column.page.width,
          (bottom - top) / column.page.height,
        ],
      });
      text.push(
        ...relevant.map((line) =>
          ci === start.columnIndex && line === start.line ? start.rest : line.text,
        ),
      );
      if(nextPassage>=0) break;
    }
    const passage = passages.filter(p => p.sectionIndex === sectionIndices.get(start)
      && start.number >= p.range[0] && start.number <= p.range[1]
      && (p.ci < start.columnIndex || (p.ci === start.columnIndex && p.li < start.lineIndex))).at(-1);
    if (passage) { regions.unshift(...passage.regions); text.unshift(passage.text); }
    const warning =
      next && next.number > start.number + 1
        ? `다음 문항 번호가 ${next.number}번으로 이어집니다. 캡처에 누락된 문항이 함께 들어갔는지 확인해 주세요.`
        : undefined;
    return {
      number: repeatedNumbers ? index+1 : start.number,
      ...(repeatedNumbers ? {sourceQuestionNumber:start.number} : {}),
      sectionLabel: columns[start.columnIndex].page.sectionLabel,
      page: columns[start.columnIndex].page.page,
      text: text.join('\n').trim(),
      regions,
      warning,
      sharedPassage: passage ? {range:passage.range,text:passage.text,pages:passage.pages} : undefined,
      sharedRegionCount: passage?.regions.length ?? 0,
    };
  });
}

function sharedRange(text: string) {
  const match = text.match(/^\s*\[\s*(\d{1,2})\s*[~～∼―–-]\s*(\d{1,2})\s*\]/);
  if (!match) return undefined;
  const from=Number(match[1]),to=Number(match[2]);
  return from >= 1 && to >= from && to <= 80 ? [from,to] as [number,number] : undefined;
}
