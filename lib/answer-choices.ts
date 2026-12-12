import type { AnalyzedQuestion } from './pdf-analysis';
import { parseQuestionContent, type QuestionBlock } from './question-content';
import { unformattedText } from './text-formatting';

const labels = '①②③④⑤';
type Question = Pick<AnalyzedQuestion, 'text'> & Partial<Pick<AnalyzedQuestion, 'type' | 'assessmentText' | 'sharedPassage' | 'visualChoices'>>;
export type AnswerChoice = { number: number; label: string; text: string; image?: string };

/** The answer remains teacher metadata; display an imported numeric answer without rewriting it. */
export function selectedChoiceNumber(answer?: string): number | undefined {
  const match = answer?.trim().match(/^([①②③④⑤1-5])(?:\s*번)?$/u);
  if (!match) return undefined;
  return labels.includes(match[1]) ? labels.indexOf(match[1]) + 1 : Number(match[1]);
}

const sequential = (choices: AnswerChoice[]) => choices.length >= 2 && choices.length <= labels.length &&
  choices.every((choice, index) => choice.label === labels[index]);
const choice = (label: string, text: string): AnswerChoice => ({number: labels.indexOf(label) + 1, label, text});

function tableChoices(block: Extract<QuestionBlock, {kind: 'table'}>): AnswerChoice[] {
  const headers = block.header ? block.rows[0].map(unformattedText) : [];
  const options: AnswerChoice[] = [];
  for (const row of block.rows.slice(block.header ? 1 : 0)) {
    const marker = unformattedText(row[0]).trim();
    if (marker.length !== 1 || !labels.includes(marker)) return [];
    const values = row.slice(1).map((value, i) => headers[i + 1]?.trim() && value ? headers[i + 1] + ' ' + value : value);
    options.push(choice(marker, values.filter(Boolean).join(' · ')));
  }
  return sequential(options) ? options : [];
}

const imageLine = /^\s*\[(?:삽입 그림|그림):[^\]\n]+\]\s*$/u;
const inlinePrompt = /밑줄\s*친|어법상|문맥상.{0,30}(?:낱말|어휘)|흐름과\s*관계|문장.{0,25}(?:들어가기|넣기)|도표의\s*내용과\s*일치/u;
const choiceBoundary = /[?？:]\s*$|\[\s*\d+(?:\.\d+)?\s*점\s*\]\s*$|(?:고르시오|선택하시오|고르세요|고르자|고른다)\s*[.。]?\s*$/u;

function textChoices(input: string, prompt: string, declared: boolean): AnswerChoice[] {
  // Convert only explicit numeric choice rows in a declared multiple-choice question.
  const text = (declared ? input.replace(/^(\s*)(?:\(([1-5])\)|([1-5])[.)])(?=\s)/gm,
    (_match, spaces: string, a?: string, b?: string) => spaces + labels[Number(a || b) - 1]) : input)
    .replace(/<(b|u)>([①②③④⑤])<\/\1>/g, '$2');
  const matches = [...text.matchAll(/[①②③④⑤]/gu)];
  // Earlier numbered references can occur in the stem or shared reading passage.
  const start = matches.map(match => match[0]).lastIndexOf('①');
  if (start < 0) return [];
  const markers = matches.slice(start);
  if (markers.length < 2 || markers.length > labels.length || markers.some((m, i) => m[0] !== labels[i])) return [];
  // Some Korean exams print each number at the end of a statement after a dotted leader.
  const dotted = markers.map((m,i) => {
    const before = text.slice(i ? markers[i-1].index + 1 : 0, m.index);
    const lines = before.split(/(?:^|\n)[ \t]*[◦○•-][ \t]*/u);
    const statement = lines.length > 1 && lines.at(-1)?.match(/^([\s\S]+?)(?:[·.…]\s*){2,}$/u);
    return statement ? choice(m[0], statement[1].trim()) : undefined;
  });
  if (dotted.every(item => item !== undefined)) return dotted as AnswerChoice[];
  // Circled numbers also enumerate conditions in free-response questions.
  const tail = unformattedText(text.slice(markers.at(-1)!.index + 1));
  if (/\n[^①-⑤]*?(?:쓰시오|구하시오|구하여라|구하라|서술하시오|증명하시오|설명하시오)\s*[.。]?\s*(?:\[[^\]]*점\s*\])?\s*$/u.test(tail)) return [];
  const prefix = text.slice(0, markers[0].index);
  const inline = inlinePrompt.test(prompt);
  const separate = !prefix.slice(prefix.lastIndexOf('\n') + 1).trim() || choiceBoundary.test(unformattedText(prefix));
  if (!separate && !(markers.length === 5 && inline)) return [];

  const bodies = markers.map((m, i) => text.slice(m.index + 1, markers[i + 1]?.index).trim());
  // In insertion questions each marker is a location within the passage.
  if (inline && markers.every(m => /\(\s*$/.test(text.slice(0, m.index)) && /^\s*\)/.test(text.slice(m.index + 1))))
    return markers.map(m => choice(m[0], ''));
  if (inline && bodies.every(body => body.startsWith('<u>'))) {
    return markers.map((m, i) => choice(m[0], bodies[i].match(/^(?:<u>[^<]*<\/u>\s*)+/)?.[0].trim() || ''));
  }
  if (inline && !separate && !/흐름과\s*관계|도표의\s*내용과\s*일치/u.test(prompt))
    return markers.map(m => choice(m[0], ''));
  const last = bodies.length - 1;
  bodies[last] = bodies[last].split(/\n\s*\*\s*(?=[A-Za-z])/u)[0].trimEnd();
  // A whole-question graph can be printed after all the choices. Preserve an
  // image-only option and the parallel arrangement when each option has images.
  const lines = bodies[last].split('\n');
  if (lines.length > 1 && !bodies.slice(0,last).some(value => /\[(?:삽입 그림|그림):/.test(value))) {
    while (lines.length > 1 && imageLine.test(lines[lines.length - 1])) lines.pop();
    bodies[last] = lines.join('\n').trimEnd();
  }
  if (bodies.some(body => !body || /^\s*:::/m.test(body))) return [];
  return markers.map((m, i) => choice(m[0], bodies[i]));
}

/** Derive only the choices actually present in this question. The caller
 * stores the selected label in the existing answer field. */
export function answerChoices(question: Question): AnswerChoice[] {
  if (/서술형|단답형|논술형|주관식/u.test(question.type ?? '')) return [];
  // The question editor may have changed the text since assessmentText was
  // calculated. Trim a known shared passage only when its saved text matches.
  const passage = question.sharedPassage?.text.trim();
  let text = question.text.trim();
  if (passage && text.startsWith(passage)) text = text.slice(passage.length).trim();
  else if (passage && question.assessmentText?.trim() && text.endsWith(question.assessmentText.trim()))
    text = question.assessmentText.trim();
  const blocks = parseQuestionContent(text);
  const prompt = unformattedText(text.slice(0, 550)).replace(/\s+/g, ' ');
  const sharedDirections = passage && unformattedText(passage.slice(0, 250)).replace(/\s+/g, ' ');
  const directions = sharedDirections && /문장.{0,25}(?:들어가기|넣기)/u.test(sharedDirections)
    ? sharedDirections + ' ' + prompt : prompt;
  const declared = /객관식|선택형/u.test(question.type ?? '');
  let options: AnswerChoice[] = [];
  // Read the last substantial block. Data tables and numbered instructions
  // earlier in the material do not become the answers to a later question.
  for (const block of [...blocks].reverse()) {
    if (block.kind === 'text' && (!block.text.trim() || block.text.split('\n').every(line => !line.trim() || imageLine.test(line)))) continue;
    if (block.kind === 'box' && !/[①-⑤]/.test(block.text) &&
      /듣기\s*문제.{0,8}끝|답을?\s*하시기\s*바랍니다/u.test(block.text)) continue;
    if (block.kind === 'table') options = tableChoices(block);
    else if (block.kind === 'text' || /선택지|답지/u.test(block.title) || inlinePrompt.test(directions) || /(?:[·.…]\s*){2,}①/u.test(block.text))
      options = textChoices(block.text, directions, declared);
    break;
  }
  const pictures = (question.visualChoices ?? []).map(v => ({...choice(v.label, ''),
    image: /^data:image\/(?:png|jpeg);base64,/u.test(v.image) ? v.image : undefined})).sort((a,b) => a.number - b.number);
  if (!sequential(pictures) || pictures.some(p => !p.image)) return options;
  return pictures.map(p => ({...p, text: options.find(o => o.label === p.label)?.text || ''}));
}
