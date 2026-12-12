import { formatTableSpans, tableCellOwners } from './table-spans';
import {
  parseQuestionContent,
  questionStructures,
  questionTextFromBlocks,
  type QuestionBlock,
} from './question-content';
import { unformattedText } from './text-formatting';
const compact = (value: string) => unformattedText(value).replace(/\s/g, '');
type Structured = Exclude<QuestionBlock, { kind: 'text' }>;
const key = (block: Structured) =>
  block.kind === 'box'
    ? compact(block.text)
    : block.rows.map((row) => row.map(compact).join('|')).join('\n');
function similar(a: string, b: string) {
  const pairs = (s: string) => {
    const chars = Array.from(compact(s));
    return new Set(chars.slice(1).map((c, i) => chars[i] + c));
  };
  const left = pairs(a),
    right = pairs(b);
  return (
    left.size > 8 &&
    [...left].filter((pair) => right.has(pair)).length / left.size > 0.6
  );
}

const unresolved =
  /[\uE000-\uF8FF\uFFFD\uFFFF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/u;
const numberToken = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/gi;
const scriptDigits = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻';
const normalDigits = '0123456789+-';

/** Comparison evidence only: never rewrite the candidate's saved text. */
function cellEvidence(value: string) {
  const text = unformattedText(value)
    .replace(
      /[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+/g,
      (run) =>
        `^{${Array.from(run)
          .map((c) => normalDigits[scriptDigits.indexOf(c)])
          .join('')}}`,
    )
    .normalize('NFKC')
    .replace(/[−–]/g, '-')
    // Formatting lengths are not values from the source cell.
    .replace(/\\(?:hspace|vspace|kern|mkern)\*?\s*\{[^{}]*\}/g, '')
    .replace(/\\(?:circ|degree)\b/g, '°')
    .replace(/\\(?:mu|micro)\b/g, 'μ')
    .replace(/\\Omega\b/g, 'Ω')
    // Ordinary and scientific notation can express the same measurement.
    .replace(
      /([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:\\times|\\cdot|×|·|\*)\s*10\s*\^\s*\{?\s*([+-]?\d+)\s*\}?/g,
      (source, coefficient: string, exponent: string) => {
        const result = Number(coefficient) * 10 ** Number(exponent);
        return Number.isFinite(result) ? String(result) : source;
      },
    )
    .replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/g, (n) => n.replace(/,/g, ''))
    .replace(
      /\\(?:mathrm|mathbf|mathit|mathsf|mathtt|text|textrm|textbf|operatorname|overline|underline|left|right|displaystyle|textstyle)\b/g,
      '',
    )
    .replace(/\\(?:quad|qquad|enspace|thinspace|medspace|thickspace)\b/g, ' ')
    // Keep unknown/semantic command names as content (e.g. \\alpha). A
    // formatting-only cell, however, must not hide that its value vanished.
    .replace(/\\([A-Za-z]+)/g, '$1')
    .replace(/\\[^A-Za-z]|[${}^_]/g, ' ');
  const numbers = [...text.matchAll(numberToken)].map((match) => ({
    raw: match[0],
    value: Number(match[0]),
  }));
  return {
    text: text.replace(/\s/g, ''),
    numbers,
    reliable: !unresolved.test(value) && /[\p{L}\p{N}]/u.test(text),
    context: text
      .replace(numberToken, '')
      .replace(/[^\p{L}]/gu, '')
      .toLowerCase(),
  };
}

const subsequence = (short: string, long: string) => {
  let at = 0;
  for (const char of long) if (char === short[at]) at++;
  return at === short.length;
};

/** Reject observable deletion, not every changed OCR value or unit spelling. */
function cellWasDeleted(source: string, candidate: string) {
  const before = cellEvidence(source),
    after = cellEvidence(candidate);
  if (!before.reliable) return false; // PUA/unknown glyphs must remain repairable.
  if (!/[\p{L}\p{N}]/u.test(after.text)) return true;
  if (!before.numbers.length || !subsequence(after.context, before.context))
    return false;
  if (after.numbers.length < before.numbers.length) {
    let at = 0;
    for (const number of before.numbers)
      if (number.value === after.numbers[at]?.value) at++;
    // Removing one or more unchanged values is deletion evidence. Substituting
    // values (including unit conversion or OCR correction) is not proof of loss.
    return at === after.numbers.length;
  }
  if (after.numbers.length !== before.numbers.length) return false;
  let deleted = false;
  for (let i = 0; i < before.numbers.length; i++) {
    const a = before.numbers[i],
      b = after.numbers[i];
    if (a.value === b.value) continue; // 030, 30.0 and 3e1 are formatting changes.
    if (b.raw.length >= a.raw.length || !subsequence(b.raw, a.raw))
      return false;
    deleted = true;
  }
  return deleted;
}

const viewTitle = (value: string) => /^(?:<보기>|〈보기〉|＜보기＞|\[보기\]|보기)$/.test(compact(value));

/** Keep the printed boundaries of a complete, unboxed prompt or option list.
 * Other image-derived boxes, including newly recovered material, stay editable. */
export function preservePrintedQuestionLayout(candidate: string, original: string) {
  const output = parseQuestionContent(candidate);
  if (!output.some(block => block.kind === 'box')) return candidate;
  const source = parseQuestionContent(original);
  const tail = source.at(-1);
  if (!tail || tail.kind !== 'text') return candidate;
  const sourceText = unformattedText(tail.text).trim();
  const choicesAt = sourceText.indexOf('①');
  if (choicesAt < 0 || (sourceText.slice(choicesAt).match(/[①②③④⑤]/g) ?? []).join('') !== '①②③④⑤') return candidate;
  const optionBox = output.at(-1);
  if (optionBox?.kind === 'box' && viewTitle(optionBox.title) && /^\s*①/.test(optionBox.text)
    && (optionBox.text.match(/[①②③④⑤]/g) ?? []).join('') === '①②③④⑤'
    && /[?？]/.test(sourceText.slice(0,choicesAt)) && !/[[<〈＜]\s*보\s*기\s*[>〉＞\]]/.test(original)) {
    const fence = `:::box ${optionBox.title}\n${optionBox.text}\n:::`;
    if (candidate.trimEnd().endsWith(fence)) return candidate.trimEnd().slice(0,-fence.length) + optionBox.text;
  }

  // A source consisting solely of an inline formula, its printed question,
  // score and choices gives positive evidence against an invented second stem.
  if (source.length !== 1 || output.length !== 3) return candidate;
  const [lead,box,rest] = output;
  if (lead.kind !== 'text' || box.kind !== 'box' || rest.kind !== 'text' || box.title.trim()) return candidate;
  const genericLead = /^(?:문항을|문제를)\s*읽고\s*(?:답|정답)을\s*고르시오[.。]?$/u;
  const mathOnly = /^(?:\$[^$\n]+\$\s*)+$/u;
  const stem = sourceText.slice(0,choicesAt).trim().replace(/^\d+[.)]\s*/u,'');
  const suffix = stem.match(/의\s*값은\s*[?？]\s*(?:\[\s*[\d.]+\s*점\s*\])?$/u);
  const options = rest.text.match(/^\s*(?:(?:문항|문제)의\s*)?값은\s*[?？]\s*(?:\[\s*[\d.]+\s*점\s*\])?\s*(①[\s\S]*)$/u);
  if (!suffix || !options || !mathOnly.test(stem.slice(0,suffix.index).trim()) || !mathOnly.test(box.text.trim())
    || !genericLead.test(unformattedText(lead.text).trim())) return candidate;
  const sourceFormula = stem.slice(0,suffix.index).trim();
  const formula = /^\$[^$]+\$/u.test(sourceFormula)
    ? box.text.trim().replace(/\$\s*\$/gu, ' ') : box.text.trim();
  return `${formula} ${suffix[0]}\n${options[1]}`;
}

/** Geometric source structures cannot silently disappear during a later AI re-read. */
export function preserveSourceStructures(candidate: string, original: string) {
  const before = questionStructures(original);
  if (!before.length) return { text: candidate, warning: '' };
  const after = questionStructures(candidate);
  let result = candidate;
  let changed = false;
  let restoredMerges = false;
  let restoredTitle = false;
  const used = new Set<QuestionBlock>();
  for (const source of before) {
    const sameKind = after.filter(
      (b) => b.kind === source.kind && !used.has(b),
    ) as Structured[];
    const matched =
      source.kind === 'table'
        ? sameKind.find(
            (b) =>
              b.kind === 'table' &&
              b.rows.length === source.rows.length &&
              b.rows[0].length === source.rows[0].length &&
              (!source.header ||
                source.rows[0].every(
                  (cell, c) =>
                    !compact(cell) ||
                    unresolved.test(cell) ||
                    cellEvidence(b.rows[0][c]).text === cellEvidence(cell).text,
                )),
          )
        : sameKind.find(
            (b) =>
              b.kind === 'box' &&
              (key(b) === key(source) || similar(source.text, b.text)),
          );
    if (matched) {
      if (
        source.kind === 'table' &&
        matched.kind === 'table' &&
        source.rows.some((row, r) =>
          row.some((cell, c) => cellWasDeleted(cell, matched.rows[r][c])),
        )
      ) {
        return {
          text: original,
          warning:
            'AI 판독에서 기존 표 셀의 내용 또는 수치가 누락되어 기존 구조를 보존했습니다. 원문과 비교해 주세요.',
        };
      }
      if (source.kind === 'table' && matched.kind === 'table' && source.spans?.length &&
        formatTableSpans(source.spans) !== formatTableSpans(matched.spans ?? [])) {
        const occupied = tableCellOwners(source.rows, source.spans);
        const cells = matched.rows.map(row => [...row]);
        for (const [r,row] of occupied.entries()) for (const [c,anchor] of row.entries()) {
          if (anchor.row === r && anchor.column === c) continue;
          // Providers may repeat the anchor text across a merge. Only discard
          // a duplicate inside a rectangle established independently by the source.
          if (cells[r][c] && compact(cells[r][c]) !== compact(cells[anchor.row][anchor.column])) {
            return {text:original, warning:'AI 판독의 표 셀 위치가 원문 병합 범위와 달라 기존 구조를 보존했습니다.'};
          }
          cells[r][c] = '';
        }
        const flat = questionTextFromBlocks([{...matched,text:''}]);
        const merged = questionTextFromBlocks([{...matched,rows:cells,spans:source.spans,text:''}]);
        if (!flat || !merged || !result.includes(flat))
          return {text:original, warning:'원문 표의 병합 범위를 유지하기 위해 기존 구조를 보존했습니다.'};
        result = result.replace(flat, () => merged);
        restoredMerges = true;
      }
      // A source-framed set of named conditions has a known empty heading.
      // Preserve it when the model reuses the same conditions under “<보기>”.
      if (source.kind === 'box' && matched.kind === 'box' && !source.title && viewTitle(matched.title)
        && /조건/.test(original) && /^\s*\(\s*가\s*\)/u.test(source.text) && /\(\s*나\s*\)/u.test(source.text)) {
        const fence = `:::box ${matched.title}\n${matched.text}\n:::`;
        if (result.includes(fence)) {
          result = result.replace(fence, () => `:::box\n${matched.text}\n:::`);
          restoredTitle = true;
        }
      }
      used.add(matched);
      continue;
    }
    // Missing only the header row: restore it using an exact match of the data rows.
    if (source.kind === 'table' && source.header) {
      const body = sameKind.find(
        (b) =>
          b.kind === 'table' &&
          b.rows.length === source.rows.length - 1 &&
          key(b) === key({ ...source, rows: source.rows.slice(1) }),
      );
      if (body?.kind === 'table') {
        const old = questionTextFromBlocks([{ ...body, text: '' }])!;
        const fixed = questionTextFromBlocks([
          {
            ...body,
            rows: [source.rows[0], ...body.rows],
            spans: source.spans,
            header: true,
            text: '',
          },
        ]);
        if (fixed && result.includes(old)) {
          result = result.replace(old, () => fixed);
          used.add(body);
          changed = true;
          continue;
        }
      }
    }
    return {
      text: original,
      warning:
        'AI 판독에서 기존 표·상자 또는 표 머리글이 누락되어 기존 구조를 보존했습니다. 원문과 비교해 주세요.',
    };
  }
  return {
    text: result,
    warning: restoredTitle ? '원문의 조건 상자에서 확인한 제목·배치를 유지했습니다.' : restoredMerges ? 'AI 판독에서 평탄화된 표에 원문의 셀 병합 범위를 복원했습니다.' : changed
      ? '누락된 표 머리글을 기존 원문 구조에서 복원했습니다.'
      : '',
  };
}
