// Canvas PNG encoders may omit pHYs or write 96 dpi regardless of the PDF scale.
// All positions here are PNG chunk offsets, including the four-byte length field.
function densityOffset(view: DataView) {
  if (view.byteLength < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) throw new Error('PNG 캡처를 읽지 못했습니다.');
  let offset = 33;
  while (offset + 12 <= view.byteLength) {
    const size = view.getUint32(offset);
    const type = view.getUint32(offset + 4);
    if (offset + 12 + size > view.byteLength) throw new Error('PNG 캡처가 손상되었습니다.');
    if (type === 0x70485973 && size === 9) return offset; // pHYs
    if (type === 0x49444154 || type === 0x49454e44) break; // IDAT or IEND
    offset += 12 + size;
  }
  return undefined;
}

export async function getPngDpi(png: Blob) {
  const view = new DataView(await png.arrayBuffer());
  const offset = densityOffset(view);
  if (offset === undefined || view.getUint8(offset + 16) !== 1) return undefined;
  const perMeter = view.getUint32(offset + 8);
  if (!perMeter || perMeter !== view.getUint32(offset + 12)) return undefined;
  return perMeter * 0.0254;
}

export async function withPngDpi(png: Blob, dpi: number) {
  const perMeter = Math.round(dpi / 0.0254);
  if (!Number.isSafeInteger(perMeter) || perMeter < 1 || perMeter > 0xffffffff) return png;
  const source = new DataView(await png.arrayBuffer());
  const existing = densityOffset(source);
  const offset = existing ?? 33; // Insert directly after IHDR, before IDAT.
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  view.setUint32(4, 0x70485973);
  view.setUint32(8, perMeter);
  view.setUint32(12, perMeter);
  view.setUint8(16, 1); // pixels per metre
  let crc = 0xffffffff;
  for (const byte of chunk.subarray(4, 17)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(17, (crc ^ 0xffffffff) >>> 0);
  return new Blob([png.slice(0, offset), chunk, png.slice(offset + (existing === undefined ? 0 : 21))], { type: 'image/png' });
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const encoded: string[] = [];
  // A multiple of three keeps intermediate blocks free of base64 padding.
  const blockSize = 24 * 1024;
  for (let offset = 0; offset < bytes.length; offset += blockSize) {
    encoded.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + blockSize))));
  }
  return `data:${blob.type};base64,${encoded.join('')}`;
}
