import {
  approximateTextWidth,
  parseQuestionContent,
  questionTextFromBlocks,
  tableColumnWeights,
  type QuestionBlock,
} from './question-content';
import { tableCellOwners, type TableSpan } from './table-spans';
import { textRuns, unformattedText } from './text-formatting';
import { latexToOmml } from './docx-math';
import { measureHwpxMath } from './hwpx-math';
import { hasUnbalancedMathDelimiters, mathForRendering, splitMathText } from './math-normalization';
import { splitSourceImageMarkers } from './source-image-markers';

const escapeXml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;',
      })[char]!,
  );
type GridBlock = Exclude<QuestionBlock, { kind: 'text' }>;
const rowsOf = (block: GridBlock) =>
  block.kind === 'box' ? [[block.text]] : block.rows;
const widthsOf = (rows: string[][], total: number, spans?: TableSpan[]) => {
  const weights = tableColumnWeights(rows, spans);
  const sum = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((weight) => Math.floor((total * weight) / sum));
  widths[widths.length - 1] += total - widths.reduce((a, b) => a + b, 0);
  return widths;
};

function spanSize(sizes: number[], start: number, count: number) {
  return sizes.slice(start, start + count).reduce((sum, size) => sum + size, 0);
}

function repeatTableHeader(block: GridBlock) {
  return block.kind === 'table' && block.header &&
    !block.spans?.some(span => span.row === 0 && span.rowSpan > 1);
}

// Newlines inside cases/matrices belong to one equation, not separate Word
// paragraphs. Normalize the delimiters while retaining the complete math span.
function paragraphLines(text: string): string[] {
  if (hasUnbalancedMathDelimiters(text) && /(?<!\\)\$(?=[A-Za-z\\{]|[^$\n]*[_^\\])/.test(text)) {
    throw new Error('수식의 $ 구분자가 닫히지 않았습니다. 문항 편집창에서 수식을 확인해 주세요.');
  }
  const lines = [''];
  for (const part of splitMathText(text)) {
    if (part.math) {
      const delimiter = part.display ? '$$' : '$';
      lines[lines.length - 1] += `${delimiter}${part.text}${delimiter}`;
    } else {
      const pieces = part.text.split('\n');
      lines[lines.length - 1] += pieces[0];
      lines.push(...pieces.slice(1));
    }
  }
  return lines;
}

function docxParagraph(
  text: string,
  header = false,
  align = 'left',
  keepNext = false,
  availableWidth = 9400,
  imageRun?: (id: string, availableWidth: number) => string,
) {
  // A partial rich-text selection can cross a TeX delimiter. Never silently
  // serialize the fragments as $...$ text if they cannot be one math object.
  if (hasUnbalancedMathDelimiters(text) && /(?<!\\)\$(?=[A-Za-z\\{]|[^$\n]*[_^\\])/.test(text)) {
    throw new Error('한 줄 수식의 $ 구분자를 확인해 주세요. 여러 줄 수식에는 $$...$$를 사용해 주세요.');
  }
  if (splitMathText(text).some((part) => part.math && /<\/?(?:b|u)>|\[\/?(?:b|u)\]/.test(part.text))) {
    throw new Error('수식 일부에 적용된 굵게·밑줄을 해제하고, $...$ 수식 전체를 선택해 서식을 적용해 주세요.');
  }
  const runs = textRuns(text)
    .map((run) => (imageRun ? splitSourceImageMarkers(run.text) : [{ kind: 'text' as const, text: run.text }]).map((piece) => piece.kind === 'image'
      ? imageRun!(piece.id, availableWidth)
      : splitMathText(piece.text).map((part) => part.math
      ? latexToOmml(mathForRendering(part.text), { display: part.display, bold: header || run.bold, underline: run.underline })
      : `<w:r><w:rPr>${header || run.bold ? '<w:b/>' : ''}${run.underline ? '<w:u w:val="single"/>' : ''}</w:rPr><w:t xml:space="preserve">${escapeXml(part.text)}</w:t></w:r>`).join('')).join(''))
    .join('');
  return `<w:p><w:pPr><w:jc w:val="${align}"/><w:spacing w:after="100" w:line="320" w:lineRule="auto"/>${keepNext ? '<w:keepNext/>' : ''}</w:pPr>${runs}</w:p>`;
}

export function docxQuestionContent(
  text: string,
  availableWidth = 9400,
  imageRun?: (id: string, availableWidth: number) => string,
): string {
  const blocks = parseQuestionContent(text);
  return blocks
    .map((block, index) => {
      if (block.kind === 'text') {
        const lines = paragraphLines(block.text);
        const followedByTable =
          blocks[index + 1] && blocks[index + 1].kind !== 'text';
        return lines
          .map((line, lineIndex) =>
            docxParagraph(
              line,
              false,
              'left',
              Boolean(followedByTable && lineIndex === lines.length - 1),
              availableWidth,
              imageRun,
            ),
          )
          .join('');
      }
      const rows = rowsOf(block);
      const widths = widthsOf(rows, availableWidth, block.kind === 'table' ? block.spans : undefined);
      const owners = tableCellOwners(rows, block.kind === 'table' ? block.spans : undefined);
      const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
        .map((side) => `<w:${side} w:val="single" w:sz="6" w:color="808080"/>`)
        .join('');
      return `${block.title ? docxParagraph(block.title, true, 'center', true, availableWidth, imageRun) : ''}<w:tbl><w:tblPr><w:tblW w:w="${availableWidth}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${borders}</w:tblBorders><w:tblCellMar><w:top w:w="150" w:type="dxa"/><w:left w:w="150" w:type="dxa"/><w:bottom w:w="150" w:type="dxa"/><w:right w:w="150" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${rows
        .map((row, r) => {
          const header = block.kind === 'table' && block.header && r === 0;
          const cells = row.map((cell, c) => {
            const owner = owners[r][c];
            if (owner.column !== c) return '';
            const width = spanSize(widths, c, owner.colSpan);
            const innerWidth = Math.max(1, width - 300);
            const continued = owner.row !== r;
            const gridSpan = owner.colSpan > 1 ? `<w:gridSpan w:val="${owner.colSpan}"/>` : '';
            const vMerge = owner.rowSpan > 1 ? `<w:vMerge w:val="${continued ? 'continue' : 'restart'}"/>` : '';
            let content: string;
            if (continued) content = '<w:p/>';
            else if (block.kind === 'box' && cell.includes(':::')) content = docxQuestionContent(cell, innerWidth, imageRun);
            else {
              const align = block.kind === 'table' && unformattedText(cell).length < 15 ? 'center' : 'left';
              content = paragraphLines(cell).map(line => docxParagraph(line, header, align, false, innerWidth, imageRun)).join('');
            }
            return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${gridSpan}${vMerge}${header ? '<w:shd w:val="clear" w:fill="EAF0F4"/>' : ''}<w:vAlign w:val="center"/></w:tcPr>${content}</w:tc>`;
          }).join('');
          return `<w:tr>${block.kind === 'table' ? `<w:trPr><w:cantSplit/>${header && repeatTableHeader(block) ? '<w:tblHeader/>' : ''}</w:trPr>` : ''}${cells}</w:tr>`;
        })
        .join('')}</w:tbl>${docxParagraph('')}`;
    })
    .join('');
}

export function prepareHwpxTableStyles(header: string) {
  const fills = header.match(
    /<hh:borderFills\b[^>]*>[\s\S]*?<\/hh:borderFills>/,
  )?.[0];
  if (!fills) throw new Error('HWPX 표 테두리 스타일을 찾지 못했습니다.');
  const ids = [...fills.matchAll(/<hh:borderFill\b[^>]*\bid="(\d+)"/g)].map(
    (match) => Number(match[1]),
  );
  const border = Math.max(0, ...ids) + 1;
  const make = (id: number, fill: boolean) =>
    `<hh:borderFill id="${id}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>${['left', 'right', 'top', 'bottom'].map((side) => `<hh:${side}Border type="SOLID" width="0.12 mm" color="#808080"/>`).join('')}<hh:diagonal type="NONE" width="0.1 mm" color="#808080"/>${fill ? '<hc:fillBrush><hc:winBrush faceColor="#EAF0F4" hatchColor="#999999" alpha="0"/></hc:fillBrush>' : ''}</hh:borderFill>`;
  return {
    header: header.replace(
      fills,
      fills
        .replace(/itemCnt="\d+"/, `itemCnt="${ids.length + 2}"`)
        .replace(
          '</hh:borderFills>',
          `${make(border, false)}${make(border + 1, true)}</hh:borderFills>`,
        ),
    ),
    border,
    headerBorder: border + 1,
  };
}

type HwpxContext = {
  paragraph: (text: string, charPr?: string, availableWidth?: number, keepNext?: boolean) => string;
  imageSize?: (id: string, availableWidth: number) => { width: number; height: number };
  nextId: () => number;
  border: number;
  headerBorder: number;
};

// HWPX math is an inline object. Reserve space for its fraction/root/script
// height as well as prose wrapping; Hancom recalculates the final object size.
function hwpxLineHeight(line: string, availableWidth: number, imageSize?: HwpxContext['imageSize']): number {
  let width = 0;
  let height = 1600;
  let pictureHeight = 0;
  let separatedTextHeight = 0;
  for (const piece of imageSize ? splitSourceImageMarkers(unformattedText(line)) : [{ kind: 'text' as const, text: unformattedText(line) }]) {
    if (piece.kind === 'image') {
      const size = imageSize!(piece.id, availableWidth);
      width += size.width;
      height = Math.max(height, size.height + 400);
      pictureHeight += size.height + 400;
      continue;
    }
    if (imageSize && piece.text.trim()) separatedTextHeight += hwpxLineHeight(piece.text, availableWidth);
    for (const part of splitMathText(piece.text)) {
      if (part.math) {
        const size = measureHwpxMath(mathForRendering(part.text), { fontSizePt: 10, display: part.display });
        width += size.width;
        height = Math.max(height, size.height + 400);
      } else width += approximateTextWidth(part.text, 0.6) * 1000;
    }
  }
  const estimate = Math.max(1, Math.ceil(width / Math.max(1000, availableWidth))) * height;
  // Pictures cannot break across lines: three images slightly wider than half
  // a cell need three rows, even when their total width suggests only two.
  // Reserve each picture and intervening text separately as a conservative
  // lower bound; leave the existing text/math-only sizing unchanged.
  return pictureHeight ? Math.max(estimate, pictureHeight + separatedTextHeight) : estimate;
}

function hwpxRowHeights(rows: string[][], widths: number[], owners: TableSpan[][], imageSize: HwpxContext['imageSize']) {
  const heights = rows.map(() => 2800);
  const merged: { owner: TableSpan; required: number }[] = [];
  rows.forEach((row, r) => row.forEach((cell, c) => {
    const owner = owners[r][c];
    if (owner.row !== r || owner.column !== c) return;
    const innerWidth = Math.max(1, spanSize(widths, c, owner.colSpan) - 1200);
    const required = paragraphLines(cell).reduce((height, line) => height + hwpxLineHeight(line, innerWidth, imageSize), 1200);
    if (owner.rowSpan === 1) heights[r] = Math.max(heights[r], required);
    else merged.push({ owner, required });
  }));
  // Account for the height already provided by adjacent cells across all spanned rows.
  for (const { owner, required } of merged) {
    const deficit = required - spanSize(heights, owner.row, owner.rowSpan);
    if (deficit <= 0) continue;
    const increment = Math.ceil(deficit / owner.rowSpan);
    for (let i = 0; i < owner.rowSpan; i++) heights[owner.row + i] += increment;
  }
  return heights;
}

export function hwpxQuestionContent(
  text: string,
  context: HwpxContext,
): string {
  const blocks = parseQuestionContent(text);
  return blocks
    .map((block, index) => {
      // Hancom may clip tables nested inside a single very tall cell. Keep every
      // inner table native, but split the enclosing box into consecutive segments.
      if (block.kind === 'box' && block.text.includes(':::')) {
        return (
          (block.title ? context.paragraph(block.title, '6', undefined, true) : '') +
          parseQuestionContent(block.text)
            .map((child) => {
              if (child.kind === 'text' && !child.text.trim()) return '';
              const source =
                child.kind === 'text'
                  ? ':::box\n' + child.text + '\n:::'
                  : child.kind === 'box'
                    ? ':::box ' + child.title + '\n' + child.text + '\n:::'
                    : questionTextFromBlocks([{ ...child, text: '' }])!;
              return hwpxQuestionContent(source, context);
            })
            .join('')
        );
      }
      if (block.kind === 'text') {
        const lines = paragraphLines(block.text).filter(line => line.trim());
        const followedByTable = blocks[index + 1] && blocks[index + 1].kind !== 'text';
        return lines.map((line, lineIndex) => context.paragraph(line, undefined, undefined,
          Boolean(followedByTable && lineIndex === lines.length - 1))).join('');
      }
      const rows = rowsOf(block);
      const widths = widthsOf(rows, 40000, block.kind === 'table' ? block.spans : undefined);
      const owners = tableCellOwners(rows, block.kind === 'table' ? block.spans : undefined);
      const heights = hwpxRowHeights(rows, widths, owners, context.imageSize);
      const paragraphId = context.nextId();
      const tableId = context.nextId();
      const height = heights.reduce((a, b) => a + b, 0);
      const table = `<hp:p id="${paragraphId}" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="0"><hp:tbl id="${tableId}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="${repeatTableHeader(block) ? 1 : 0}" rowCnt="${rows.length}" colCnt="${widths.length}" cellSpacing="0" borderFillIDRef="${context.border}" noAdjust="0"><hp:sz width="40000" widthRelTo="ABSOLUTE" height="${height}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="400" bottom="400"/><hp:inMargin left="600" right="600" top="600" bottom="600"/>${rows
        .map(
          (row, r) =>
            `<hp:tr>${row
              .map((cell, c) => {
                const owner = owners[r][c];
                if (owner.row !== r || owner.column !== c) return '';
                const width = spanSize(widths, c, owner.colSpan);
                const height = spanSize(heights, r, owner.rowSpan);
                const header =
                  block.kind === 'table' && block.header && r === 0;
                return `<hp:tc name="" header="${header ? 1 : 0}" hasMargin="1" protect="0" editable="0" dirty="1" borderFillIDRef="${header ? context.headerBorder : context.border}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${paragraphLines(cell)
                  .map((line) => context.paragraph(line, undefined, Math.max(1, width - 1200)))
                  .join(
                    '',
                  )}</hp:subList><hp:cellAddr colAddr="${c}" rowAddr="${r}"/><hp:cellSpan colSpan="${owner.colSpan}" rowSpan="${owner.rowSpan}"/><hp:cellSz width="${width}" height="${height}"/><hp:cellMargin left="600" right="600" top="600" bottom="600"/></hp:tc>`;
              })
              .join('')}</hp:tr>`,
        )
        .join('')}</hp:tbl><hp:t/></hp:run></hp:p>`;
      return `${block.title ? context.paragraph(block.title, '6', undefined, true) : ''}${table}${context.paragraph('')}`;
    })
    .join('');
}
