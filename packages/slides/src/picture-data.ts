import { decodeSlideBytes } from './base64.ts';

/** Validate the same embedded image signatures during native editing and PPTX export. */
export function pictureData(input: { data: string; contentType: 'image/png' | 'image/jpeg' | 'image/gif' }) {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(input.data) || input.data.length % 4)
    throw new TypeError('Image data must be base64.');
  const bytes = decodeSlideBytes(input.data);
  const valid = input.contentType === 'image/png'
    ? [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)
    : input.contentType === 'image/gif'
      ? /^GIF8[79]a$/.test(String.fromCharCode(...bytes.subarray(0, 6)))
      : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!valid) throw new TypeError('Image bytes do not match the content type.');
  return bytes;
}
