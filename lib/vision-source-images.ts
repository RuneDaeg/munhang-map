import { splitSourceImageMarkers } from './source-image-markers';

function withoutSpaces(text: string) {
  const offsets: number[] = [];
  const characters: string[] = [];
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i])) continue;
    offsets.push(i);
    characters.push(text[i]);
  }
  return { text: characters.join(''), offsets };
}

function uniquePosition(text: string, phrase: string) {
  if (!phrase) return undefined;
  const start = text.indexOf(phrase);
  if (start < 0 || text.indexOf(phrase, start + 1) >= 0) return undefined;
  return start;
}

// Figure IDs come from the local PDF. A vision response may omit them, move
// them to the end, duplicate them or substitute its own image labels.
export function restoreRecognitionImagePositions(source: string, candidate: string): string | undefined {
  if (candidate === source) return source;
  const plainCandidate = splitSourceImageMarkers(candidate).flatMap(part => part.kind === 'text' ? [part.text] : []).join('');
  const target = withoutSpaces(plainCandidate);
  const sourceParts = splitSourceImageMarkers(source);
  // Group adjacent markers (including intervening whitespace) at one text boundary.
  const spans: { start: number; end: number; at: number }[] = [];
  let plainSource = '';
  let offset = 0;
  let compactLength = 0;
  for (const part of sourceParts) {
    if (part.kind === 'text') {
      plainSource += part.text;
      compactLength += part.text.replace(/\s/g, '').length;
      offset += part.text.length;
    } else {
      const end = offset + part.marker.length;
      const previous = spans[spans.length - 1];
      if (previous?.at === compactLength) previous.end = end;
      else spans.push({ start: offset, end, at: compactLength });
      offset = end;
    }
  }
  const compactSource = plainSource.replace(/\s/g, '');
  const insertions: { start: number; end: number; content: string }[] = [];
  let lastSlot = -1;
  for (const span of spans) {
    const before = compactSource.slice(Math.max(0, span.at - 20), span.at);
    const after = compactSource.slice(span.at, span.at + 20);
    const together = uniquePosition(target.text, before + after);
    let slot: number;
    if (target.text === compactSource) slot = span.at;
    else if (together !== undefined && before.length + after.length >= 8) slot = together + before.length;
    else {
      const prev = before.length >= 8 ? uniquePosition(target.text, before) : undefined;
      const next = after.length >= 8 ? uniquePosition(target.text, after) : undefined;
      if ((prev === undefined && next === undefined) ||
          (prev !== undefined && next !== undefined && prev + before.length !== next)) return undefined;
      slot = prev === undefined ? next! : prev + before.length;
    }
    if (slot <= lastSlot) return undefined;
    lastSlot = slot;
    let start = span.start, end = span.end;
    while (start > 0 && /\s/.test(source[start - 1])) start--;
    while (end < source.length && /\s/.test(source[end])) end++;
    insertions.push({
      start: slot === 0 ? 0 : target.offsets[slot - 1] + 1,
      end: target.offsets[slot] ?? plainCandidate.length,
      content: source.slice(start, end),
    });
  }
  let result = '', copied = 0;
  for (const insertion of insertions) {
    result += plainCandidate.slice(copied, insertion.start) + insertion.content;
    copied = insertion.end;
  }
  return result + plainCandidate.slice(copied);
}
