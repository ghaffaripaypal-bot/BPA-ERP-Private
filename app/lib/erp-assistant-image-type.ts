import { backgroundImageType } from './appearance.mjs';

export type AssistantImageType = 'image/png' | 'image/jpeg' | 'image/webp';
const maxSide = 8192;
const maxPixels = 20_000_000;

function usable(width: number, height: number) {
  return width > 0 && height > 0 && width <= maxSide && height <= maxSide && width * height <= maxPixels;
}

function code(bytes: Uint8Array, offset: number) {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

function png(bytes: Uint8Array, view: DataView) {
  if (bytes.length < 45 || view.getUint32(8) !== 13 || code(bytes, 12) !== 'IHDR' ||
      !usable(view.getUint32(16), view.getUint32(20))) return false;
  let firstData = false;
  for (let offset = 33; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset), kind = code(bytes, offset + 4), next = offset + length + 12;
    if (next > bytes.length || kind === 'IHDR' || kind === 'acTL') return false;
    if (kind === 'IEND') return firstData && length === 0 && next === bytes.length;
    if (kind === 'IDAT' && length > 0) firstData = true;
    offset = next;
  }
  return false;
}

function jpeg(bytes: Uint8Array, view: DataView) {
  if (bytes.length < 18 || view.getUint16(bytes.length - 2) !== 0xffd9) return false;
  let frame = false;
  for (let offset = 2; offset + 4 < bytes.length;) {
    if (bytes[offset++] !== 255) return false;
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length) return false;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length >= bytes.length - 2) return false;
    if (marker === 0xda) return frame && length >= 6;
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (frame || length < 8 || !usable(view.getUint16(offset + 5), view.getUint16(offset + 3))) return false;
      frame = true;
    }
    offset += length;
  }
  return false;
}

function webp(bytes: Uint8Array, view: DataView) {
  if (bytes.length < 24 || view.getUint32(4, true) + 8 !== bytes.length) return false;
  const uint24 = (i: number) => bytes[i] + 256 * bytes[i + 1] + 65536 * bytes[i + 2];
  let canvas: [number, number] | null = null, image: [number, number] | null = null;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const kind = code(bytes, offset), size = view.getUint32(offset + 4, true), start = offset + 8;
    const next = start + size + (size % 2);
    if (next > bytes.length || kind === 'ANIM' || kind === 'ANMF') return false;
    if (kind === 'VP8X') {
      if (offset !== 12 || size !== 10 || (bytes[start] & 2)) return false;
      canvas = [uint24(start + 4) + 1, uint24(start + 7) + 1];
    } else if (kind === 'VP8 ') {
      if (image || size <= 10 || bytes[start] & 1 || view.getUint16(start + 3) !== 0x9d01 || bytes[start + 5] !== 0x2a) return false;
      image = [view.getUint16(start + 6, true) & 0x3fff, view.getUint16(start + 8, true) & 0x3fff];
    } else if (kind === 'VP8L') {
      if (image || size <= 5 || bytes[start] !== 0x2f || bytes[start + 4] >> 5) return false;
      const bits = view.getUint32(start + 1, true);
      image = [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
    }
    offset = next;
  }
  return offset === bytes.length && image !== null && usable(...image) && (!canvas || (canvas[0] === image[0] && canvas[1] === image[1]));
}

export function assistantImageType(bytes: Uint8Array): AssistantImageType | null {
  const type = backgroundImageType(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (type === 'image/png' && png(bytes, view)) return 'image/png';
  if (type === 'image/jpeg' && jpeg(bytes, view)) return 'image/jpeg';
  if (type === 'image/webp' && webp(bytes, view)) return 'image/webp';
  return null;
}
