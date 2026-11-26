import { computeCRC32, decodeUtf8, encodeUtf8, readAsciiFixed, readUint32LE, writeAsciiFixed, writeUint32LE } from '../nand/crypto';

/**
 * Nintendo 3DS HID:USER hardware button bitmasks (authentic libctru values).
 */
export const HID_KEYS = {
  KEY_A: 1 << 0,
  KEY_B: 1 << 1,
  KEY_SELECT: 1 << 2,
  KEY_START: 1 << 3,
  KEY_DRIGHT: 1 << 4,
  KEY_DLEFT: 1 << 5,
  KEY_DUP: 1 << 6,
  KEY_DDOWN: 1 << 7,
  KEY_R: 1 << 8,
  KEY_L: 1 << 9,
  KEY_X: 1 << 10,
  KEY_Y: 1 << 11,
  KEY_TOUCH: 1 << 20,
} as const;

export type HidKeyName = keyof typeof HID_KEYS;

export const GFX_TOP = 0 as const;
export const GFX_BOTTOM = 1 as const;
export type ScreenId = typeof GFX_TOP | typeof GFX_BOTTOM;

export const SCREEN_DIMS = {
  [GFX_TOP]: { width: 400, height: 240 },
  [GFX_BOTTOM]: { width: 320, height: 240 },
} as const;

export const ABI_HEADER_SIZE = 44; // 0x2C bytes
export const ABI_SMDH_SIZE = 512; // 0x200 compact SMDH block
export const ABI_3DSX_MAGIC = '3DSX';
export const ABI_SMDH_MAGIC = 'SMDH';

export const ABI_FLAG_HAS_SMDH = 1 << 0;
export const ABI_FLAG_LIBCTR_JS = 1 << 1;

export interface SmdhMetadata {
  shortTitle: string;
  longTitle: string;
  publisher: string;
  titleId: string; // 16-char hex, usually 00040000xxxxxxxx
  productCode: string; // CTR-H-XXXX
  version: string; // e.g. v1.0.0
  accentColor: string; // #RRGGBB
  saveSupported: boolean;
}

export interface Parsed3dsxBinary {
  magic: string;
  headerSize: number;
  relocHeaderSize: number;
  formatVersion: number;
  flags: number;
  codeSize: number;
  rodataSize: number;
  dataSize: number;
  bssSize: number;
  smdhOffset: number;
  smdhSize: number;
  codeCrc32: number;
  smdh: SmdhMetadata;
  code: string;
  totalBytes: number;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function normalizeHomebrewTitleId(rawId?: string, seedName = 'HOMEBREW'): string {
  if (rawId && /^00040000[0-9A-Fa-f]{8}$/.test(rawId.trim())) {
    return rawId.trim().toUpperCase();
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < seedName.length; i++) {
    hash ^= seedName.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  // Keep Title ID Low in 0x000F2000..0x000FFFFF or high range so it never collides with Nintendo system IDs
  const low = ((hash & 0x000fffff) | 0x000f2000) >>> 0;
  return `00040000${low.toString(16).toUpperCase().padStart(8, '0')}`;
}

function writeUint16LE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
}

function readUint16LE(buf: Uint8Array, offset: number): number {
  return buf[offset] | (buf[offset + 1] << 8);
}

export function buildSmdhBlock(meta: SmdhMetadata): Uint8Array {
  const buf = new Uint8Array(ABI_SMDH_SIZE);
  writeAsciiFixed(buf, 0x00, ABI_SMDH_MAGIC, 4);
  writeUint16LE(buf, 0x04, 1); // version
  writeUint16LE(buf, 0x06, 0); // reserved
  writeAsciiFixed(buf, 0x08, meta.shortTitle.slice(0, 63), 64);
  writeAsciiFixed(buf, 0x48, meta.longTitle.slice(0, 127), 128);
  writeAsciiFixed(buf, 0xc8, meta.publisher.slice(0, 63), 64);
  writeAsciiFixed(buf, 0x108, meta.titleId.slice(0, 16), 16);
  writeAsciiFixed(buf, 0x118, meta.productCode.slice(0, 16), 16);
  writeAsciiFixed(buf, 0x128, meta.version.slice(0, 16), 16);
  writeAsciiFixed(buf, 0x138, meta.accentColor.slice(0, 16), 16);
  writeUint32LE(buf, 0x148, meta.saveSupported ? 1 : 0);
  return buf;
}

export function parseSmdhBlock(buf: Uint8Array): SmdhMetadata {
  if (buf.byteLength < ABI_SMDH_SIZE || readAsciiFixed(buf, 0x00, 4) !== ABI_SMDH_MAGIC) {
    throw new Error('Invalid SMDH metadata header');
  }
  const shortTitle = readAsciiFixed(buf, 0x08, 64) || 'Homebrew Title';
  const longTitle = readAsciiFixed(buf, 0x48, 128) || shortTitle;
  const publisher = readAsciiFixed(buf, 0xc8, 64) || 'CTR DevKit';
  const titleId = normalizeHomebrewTitleId(readAsciiFixed(buf, 0x108, 16), shortTitle);
  const productCode = readAsciiFixed(buf, 0x118, 16) || 'CTR-H-BREW';
  const version = readAsciiFixed(buf, 0x128, 16) || 'v1.0.0';
  const accentColor = readAsciiFixed(buf, 0x138, 16) || '#0284c7';
  const saveSupported = (readUint32LE(buf, 0x148) & 1) === 1;
  return {
    shortTitle,
    longTitle,
    publisher,
    titleId,
    productCode,
    version,
    accentColor,
    saveSupported,
  };
}

/**
 * Compiles libctr JavaScript code + SMDH metadata into an executable binary .3dsx container.
 */
export function build3dsxBinary(
  code: string,
  meta: Partial<SmdhMetadata> & { shortTitle: string }
): Uint8Array {
  const normalizedTitleId = normalizeHomebrewTitleId(meta.titleId, meta.shortTitle);
  const smdhMeta: SmdhMetadata = {
    shortTitle: meta.shortTitle.trim() || 'Untitled App',
    longTitle: (meta.longTitle ?? meta.shortTitle).trim() || 'Untitled 3DS App',
    publisher: (meta.publisher ?? 'CTR Homebrew Dev').trim() || 'CTR Homebrew Dev',
    titleId: normalizedTitleId,
    productCode: meta.productCode ?? `CTR-H-${normalizedTitleId.slice(-4)}`,
    version: meta.version ?? 'v1.0.0',
    accentColor: /^#[0-9A-Fa-f]{6}$/.test(meta.accentColor ?? '') ? meta.accentColor! : '#0284c7',
    saveSupported: meta.saveSupported ?? true,
  };

  const smdhBytes = buildSmdhBlock(smdhMeta);
  const codeBytes = encodeUtf8(code);
  const smdhOffset = ABI_HEADER_SIZE;
  const codeOffset = smdhOffset + smdhBytes.byteLength;
  const out = new Uint8Array(codeOffset + codeBytes.byteLength);

  // 44-byte 3DSX ABI Header
  writeAsciiFixed(out, 0x00, ABI_3DSX_MAGIC, 4);
  writeUint16LE(out, 0x04, ABI_HEADER_SIZE);
  writeUint16LE(out, 0x06, 0); // relocHeaderSize
  writeUint32LE(out, 0x08, 1); // formatVersion
  writeUint32LE(out, 0x0c, ABI_FLAG_HAS_SMDH | ABI_FLAG_LIBCTR_JS);
  writeUint32LE(out, 0x10, codeBytes.byteLength); // codeSize
  writeUint32LE(out, 0x14, 0); // rodataSize
  writeUint32LE(out, 0x18, 0); // dataSize
  writeUint32LE(out, 0x1c, 0x100000); // 1 MB nominal BSS reservation
  writeUint32LE(out, 0x20, smdhOffset);
  writeUint32LE(out, 0x24, smdhBytes.byteLength);
  writeUint32LE(out, 0x28, computeCRC32(codeBytes));

  out.set(smdhBytes, smdhOffset);
  out.set(codeBytes, codeOffset);
  return out;
}

/**
 * Parses and validates a .3dsx executable container (magic, bounds, CRC32, SMDH).
 */
export function parse3dsxBinary(bytes: Uint8Array): Parsed3dsxBinary {
  if (bytes.byteLength < ABI_HEADER_SIZE) {
    throw new Error(`Truncated .3dsx binary (${bytes.byteLength} bytes)`);
  }
  const magic = readAsciiFixed(bytes, 0x00, 4);
  if (magic !== ABI_3DSX_MAGIC) {
    throw new Error(`Invalid .3dsx magic "${magic}" (expected "3DSX")`);
  }
  const headerSize = readUint16LE(bytes, 0x04);
  const relocHeaderSize = readUint16LE(bytes, 0x06);
  const formatVersion = readUint32LE(bytes, 0x08);
  const flags = readUint32LE(bytes, 0x0c);
  const codeSize = readUint32LE(bytes, 0x10);
  const rodataSize = readUint32LE(bytes, 0x14);
  const dataSize = readUint32LE(bytes, 0x18);
  const bssSize = readUint32LE(bytes, 0x1c);
  const smdhOffset = readUint32LE(bytes, 0x20);
  const smdhSize = readUint32LE(bytes, 0x24);
  const codeCrc32 = readUint32LE(bytes, 0x28);

  if (smdhOffset + smdhSize > bytes.byteLength || smdhSize < ABI_SMDH_SIZE) {
    throw new Error('Corrupt SMDH offset/size inside .3dsx header');
  }
  const smdh = parseSmdhBlock(bytes.subarray(smdhOffset, smdhOffset + smdhSize));

  const codeStart = smdhOffset + smdhSize;
  if (codeStart + codeSize > bytes.byteLength) {
    throw new Error('Truncated code segment inside .3dsx binary');
  }
  const codeSlice = bytes.subarray(codeStart, codeStart + codeSize);
  if (computeCRC32(codeSlice) !== codeCrc32) {
    throw new Error('Code segment CRC32 verification failed');
  }

  return {
    magic,
    headerSize,
    relocHeaderSize,
    formatVersion,
    flags,
    codeSize,
    rodataSize,
    dataSize,
    bssSize,
    smdhOffset,
    smdhSize,
    codeCrc32,
    smdh,
    code: decodeUtf8(codeSlice),
    totalBytes: bytes.byteLength,
  };
}
