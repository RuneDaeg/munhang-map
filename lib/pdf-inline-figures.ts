import type { CaptureBox, PageText } from './pdf-layout';
import { joinImageTiles } from './pdf-raster-structures';
import type { PdfStructure } from './pdf-structures';

export type FigureArea = { x: number; y: number; width: number; height: number };
export type PdfFigure = { id: string; label: string; box: CaptureBox };

const right = (r: FigureArea) => r.x + r.width;
const bottom = (r: FigureArea) => r.y + r.height;
const overlaps = (a: FigureArea, b: FigureArea) =>
  a.x < right(b) && b.x < right(a) && a.y < bottom(b) && b.y < bottom(a);
const contains = (outer: FigureArea, inner: FigureArea, pad = 0) =>
  inner.x >= outer.x - pad && inner.y >= outer.y - pad &&
  right(inner) <= right(outer) + pad && bottom(inner) <= bottom(outer) + pad;

/** Keep crops and text markers tied to the very same PDF paint operation. */
export function regionFigures(raw: (FigureArea & {ink?: FigureArea})[], bounds: FigureArea, width: number, height: number,
  page: number, choiceBoxes: CaptureBox[]) {
  const choices = choiceBoxes.map(([x,y,w,h]) => ({x:x*width,y:y*height,width:w*width,height:h*height}));
  const tiles = joinImageTiles(raw.map((image, i) => ({...image, id: String(i + 1)})));
  const images = tiles.flatMap(image => {
    // Tile numbers form a list only for composite images. Trimming pieces
    // independently would cut real illustrations that span a tile seam.
    const ink = raw[Number(image.id) - 1]?.ink;
    const area = contains(bounds, image, 1) ? image : ink && contains(bounds, ink, 1) ? ink : undefined;
    if (!area || area.width <= 5 || area.height <= 5 || choices.some(choice => overlaps(choice, area))) return [];
    return [{...area, id:image.id, ink}];
  });
  const figures = new Map<string, PdfFigure>();

  function marker(image: FigureArea, label: string, labels: PageText[] = [], crop = image) {
    const index = images.find(a => a === image);
    if (!index) return undefined;
    const id = 'pdf-p' + page + '-i' + index.id.split('+')[0];
    const extents = [crop, ...labels.flatMap(i => [i, ...(i.sourceBounds ? [i.sourceBounds] : [])])];
    const x = Math.max(0, bounds.x, Math.min(...extents.map(r => r.x)) - 1.5);
    const y = Math.max(0, bounds.y, Math.min(...extents.map(r => r.y)) - 1.5);
    const x2 = Math.min(width, right(bounds), Math.max(...extents.map(right)) + 1.5);
    const y2 = Math.min(height, bottom(bounds), Math.max(...extents.map(bottom)) + 1.5);
    figures.set(id, {id, label, box:[x / width, y / height, (x2-x) / width, (y2-y) / height]});
    return '[삽입 그림: ' + id + ']';
  }
  function freestanding(items: PageText[], blocks: PdfStructure[]) {
    const placed: PdfStructure[] = [];
    for (const image of images) {
      if (figures.has('pdf-p' + page + '-i' + image.id.split('+')[0]) ||
        images.some(other => other !== image && overlaps(other, image))) continue;
      // A graph's axis labels need to stay with the diagram. Let the label
      // matcher handle them before treating unused white padding as prose.
      const crop = [image.ink, image].find(candidate => candidate && candidate.width >= 16 && candidate.height >= 14 &&
        contains(bounds, candidate, 1) && !items.some(item => overlaps(candidate, item)) &&
        !blocks.some(block => overlaps(block, candidate) && !(block.kind === 'box' && !block.inlineContent &&
          contains(block, candidate) && block.width * block.height > candidate.width * candidate.height * 1.08)));
      if (!crop) continue;
      const inlineContent = marker(image, '문항 그림', [], crop);
      placed.push({...crop, kind:'box', title:'', text:'', rows:[], header:false, sourceItems:[], inlineContent});
    }
    return placed;
  }
  return {images, marker, freestanding, figures};
}
