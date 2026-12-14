/** Prefer typed-array codecs where available, with a fallback for older browsers. */
export function decodeSlideBytes(data: string) {
  const bytes: typeof Uint8Array & { fromBase64?: (data: string) => Uint8Array } = Uint8Array;
  if (bytes.fromBase64) return bytes.fromBase64(data);
  const binary = atob(data);
  const result = new Uint8Array(binary.length);
  for (let i = 0; i < result.length; i++) result[i] = binary.charCodeAt(i);
  return result;
}
