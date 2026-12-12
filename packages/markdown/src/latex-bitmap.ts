type Density = { x: number; y: number };

function pngDensity(data: DataView): Density | undefined {
  for (let offset = 8; offset + 12 <= data.byteLength;) {
    const length = data.getUint32(offset);
    const chunk = data.getUint32(offset + 4);
    if (offset + 12 + length > data.byteLength || chunk === 0x49444154) break; // IDAT
    if (chunk === 0x70485973 && length === 9 && data.getUint8(offset + 16) === 1) { // pHYs, pixels/metre
      return {
        x: Math.round(data.getUint32(offset + 8) * 0.0254),
        y: Math.round(data.getUint32(offset + 12) * 0.0254),
      };
    }
    offset += length + 12;
  }
}

/** Read just the resolution tags from the primary TIFF directory in an Exif segment. */
function exifDensity(data: DataView): Density | undefined {
  if (data.byteLength < 8) return;
  const little = data.getUint16(0) === 0x4949;
  const short = (offset: number) => data.getUint16(offset, little);
  const long = (offset: number) => data.getUint32(offset, little);
  if (short(2) !== 42) return;
  const start = long(4);
  if (start + 2 > data.byteLength) return;
  const count = short(start);
  let x = 0, y = 0, unit = 2;
  for (let i = 0; i < count; i++) {
    const entry = start + 2 + i * 12;
    if (entry + 12 > data.byteLength) return;
    const tag = short(entry);
    if (long(entry + 4) !== 1) continue;
    if (tag === 0x128 && short(entry + 2) === 3) unit = short(entry + 8);
    if ((tag === 0x11a || tag === 0x11b) && short(entry + 2) === 5) {
      const offset = long(entry + 8);
      if (offset + 8 > data.byteLength || !long(offset + 4)) return;
      const value = long(offset) / long(offset + 4);
      if (tag === 0x11a) x = value;
      else y = value;
    }
  }
  if (x && y && (unit === 2 || unit === 3))
    return unit === 3 ? { x: x * 2.54, y: y * 2.54 } : { x, y };
}

function jpegDensity(data: DataView): Density | undefined {
  for (let offset = 2; offset + 4 <= data.byteLength;) {
    const marker = data.getUint16(offset);
    if (marker === 0xffda || marker === 0xffd9) break; // Start of scan or end of image.
    const length = data.getUint16(offset + 2);
    if (length < 2 || offset + 2 + length > data.byteLength) break;
    if (marker === 0xffe0 && length >= 16 && data.getUint32(offset + 4) === 0x4a464946) {
      const unit = data.getUint8(offset + 11);
      const factor = unit === 2 ? 2.54 : unit === 1 ? 1 : 0;
      const x = data.getUint16(offset + 12) * factor;
      const y = data.getUint16(offset + 14) * factor;
      if (x && y) return { x, y };
    }
    if (marker === 0xffe1 && length >= 8 && data.getUint32(offset + 4) === 0x45786966) {
      const density = exifDensity(new DataView(data.buffer, data.byteOffset + offset + 10, length - 8));
      if (density) return density;
    }
    offset += length + 2;
  }
}

/** Natural print size in CSS pixels. pdfTeX assumes 72 dpi when a bitmap has no density. */
export function latexBitmapSize(bytes: Uint8Array, width: number, height: number) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const density = bytes.length >= 8 && data.getUint32(0) === 0x89504e47
    ? pngDensity(data)
    : bytes.length >= 2 && data.getUint16(0) === 0xffd8 ? jpegDensity(data) : undefined;
  return { width: width * 96 / (density?.x || 72), height: height * 96 / (density?.y || 72) };
}
