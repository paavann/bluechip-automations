/**
 * Converts an ArrayBuffer to base64 in chunks so large PDFs do not overflow the call stack.
 * Works in both MV3 Service Workers and Content Scripts.
 */
export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts: string[] = [];

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...chunk));
  }

  return btoa(parts.join(''));
}
