import { fcram } from '../ram/fcram';
import { soundEngine } from '../audio/soundEngine';
import { GFX_BOTTOM, GFX_TOP, HID_KEYS, SCREEN_DIMS, ScreenId } from './abi3dsx';
import { hidBridge, TouchReadState } from './hidState';
import { CtrSpriteAsset, parseSpriteAsset } from '../nand/ncch';

export interface C2DDisplayApi {
  readonly TOP: ScreenId;
  readonly BOTTOM: ScreenId;
  setDepth: (depthPx: number) => void;
  clear: (screen: ScreenId, color?: string) => void;
  drawRect: (screen: ScreenId, x: number, y: number, w: number, h: number, color: string, zDepth?: number) => void;
  drawStrokeRect: (
    screen: ScreenId,
    x: number,
    y: number,
    w: number,
    h: number,
    color: string,
    lineWidth?: number,
    zDepth?: number
  ) => void;
  drawCircle: (screen: ScreenId, cx: number, cy: number, r: number, color: string, zDepth?: number) => void;
  drawLine: (
    screen: ScreenId,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    width?: number,
    zDepth?: number
  ) => void;
  drawTriangle: (
    screen: ScreenId,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
    color: string,
    zDepth?: number
  ) => void;
  drawText: (
    screen: ScreenId,
    x: number,
    y: number,
    text: string,
    color?: string,
    sizePx?: number,
    align?: CanvasTextAlign,
    zDepth?: number
  ) => void;
  drawPixel: (screen: ScreenId, x: number, y: number, color: string, zDepth?: number) => void;
  drawSprite: (
    screen: ScreenId,
    sprite: CtrSpriteAsset | null | undefined,
    x: number,
    y: number,
    pixelScale?: number,
    zDepth?: number,
    flipX?: boolean
  ) => void;
}

export interface GfxApi {
  readonly TOP_WIDTH: number;
  readonly TOP_HEIGHT: number;
  readonly BOTTOM_WIDTH: number;
  readonly BOTTOM_HEIGHT: number;
  initDefault: () => void;
  set3D: (enabled: boolean) => void;
  flushBuffers: () => void;
  swapBuffers: () => void;
  getContext: (screen: ScreenId) => CanvasRenderingContext2D | null;
  getWidth: (screen: ScreenId) => number;
  getHeight: (screen: ScreenId) => number;
}

export interface HidApi {
  scanInput: () => void;
  keysHeld: () => number;
  keysDown: () => number;
  keysUp: () => number;
  touchRead: () => TouchReadState;
  isHeld: (keyMask: number) => boolean;
  isDown: (keyMask: number) => boolean;
  isUp: (keyMask: number) => boolean;
}

export type SfxPreset = 'confirm' | 'laser' | 'hit' | 'coin' | 'error' | 'jump';

export interface NdspApi {
  playTone: (freqHz: number, durationMs?: number, wave?: OscillatorType, gain?: number) => void;
  playSFX: (preset: SfxPreset) => void;
}

export interface FsSaveApi {
  write: (data: unknown) => void;
  read: <T = unknown>(fallback: T) => T;
  remove: () => void;
}

export interface OsApi {
  get3DSliderState: () => number;
  getTime: () => number;
  getTitleId: () => string;
  getVersion: () => string;
}

export interface SvcApi {
  allocHeap: (label: string, bytes: number) => boolean;
  freeHeap: (label: string) => void;
  getFcramStats: () => { totalBytes: number; usedBytes: number; freeBytes: number };
}

export interface RomFsApi {
  list: () => string[];
  exists: (path: string) => boolean;
  readText: (path: string) => string;
  readJson: <T = unknown>(path: string) => T;
  readSprite: (path: string) => CtrSpriteAsset;
}

export interface LibCtrRuntime {
  readonly gfx: GfxApi;
  readonly c2d: C2DDisplayApi;
  readonly hid: HidApi;
  readonly ndsp: NdspApi;
  readonly fs: FsSaveApi;
  readonly romfs: RomFsApi;
  readonly os: OsApi;
  readonly svc: SvcApi;
  readonly keys: typeof HID_KEYS;
  readonly aptMainLoop: () => boolean;
  readonly consolePrint: (screen: ScreenId, line: string) => void;
  readonly consoleClear: (screen?: ScreenId) => void;
  readonly renderConsoleOverlay: () => void;
  readonly dispose: () => void;
}

export interface HomebrewProgramHooks {
  init?: (ctr: LibCtrRuntime) => void;
  update?: (ctr: LibCtrRuntime, dt: number) => void;
  drawTop?: (c2d: C2DDisplayApi, gfx: GfxApi, ctr: LibCtrRuntime) => void;
  drawBottom?: (c2d: C2DDisplayApi, gfx: GfxApi, ctr: LibCtrRuntime) => void;
  onFrame?: (ctr: LibCtrRuntime, dt: number) => void;
  onExit?: (ctr: LibCtrRuntime) => void;
}

export interface RuntimeHostHooks {
  titleId: string;
  romfsFiles?: Record<string, string>;
  getTopCtx: () => CanvasRenderingContext2D | null;
  getBottomCtx: () => CanvasRenderingContext2D | null;
  getDepth3D: () => number;
  isRunning: () => boolean;
  readSaveRaw: (titleId: string) => string | undefined;
  writeSaveRaw: (titleId: string, rawJson: string | null) => void;
}

export function createLibCtrRuntime(host: RuntimeHostHooks): LibCtrRuntime {
  let prevMask = 0;
  let heldMask = 0;
  let downMask = 0;
  let upMask = 0;
  let stereoscopyEnabled = true;
  let currentZDepth = 0;
  const allocatedHeapIds = new Set<string>();
  const consoleLines: Record<ScreenId, string[]> = {
    [GFX_TOP]: [],
    [GFX_BOTTOM]: [],
  };

  const getCtx = (screen: ScreenId): CanvasRenderingContext2D | null => {
    return screen === GFX_TOP ? host.getTopCtx() : host.getBottomCtx();
  };

  const shiftX = (screen: ScreenId, x: number, zDepth?: number): number => {
    if (screen !== GFX_TOP || !stereoscopyEnabled) return x;
    const z = zDepth ?? currentZDepth;
    return x + z * host.getDepth3D() * 6;
  };

  const c2d: C2DDisplayApi = {
    TOP: GFX_TOP,
    BOTTOM: GFX_BOTTOM,
    setDepth(depthPx: number) {
      currentZDepth = Number.isFinite(depthPx) ? depthPx : 0;
    },
    clear(screen, color = '#020617') {
      const ctx = getCtx(screen);
      if (!ctx) return;
      const dims = SCREEN_DIMS[screen];
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, dims.width, dims.height);
    },
    drawRect(screen, x, y, w, h, color, zDepth) {
      const ctx = getCtx(screen);
      if (!ctx) return;
      ctx.fillStyle = color;
      ctx.fillRect(shiftX(screen, x, zDepth), y, w, h);
    },
    drawStrokeRect(screen, x, y, w, h, color, lineWidth = 1.5, zDepth) {
      const ctx = getCtx(screen);
      if (!ctx) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.strokeRect(shiftX(screen, x, zDepth), y, w, h);
    },
    drawCircle(screen, cx, cy, r, color, zDepth) {
      const ctx = getCtx(screen);
      if (!ctx) return;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(shiftX(screen, cx, zDepth), cy, Math.max(0, r), 0, Math.PI * 2);
      ctx.fill();
    },
    drawLine(screen, x1, y1, x2, y2, color, width = 1.5, zDepth) {
      const ctx = getCtx(screen);
      if (!ctx) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(shiftX(screen, x1, zDepth), y1);
      ctx.lineTo(shiftX(screen, x2, zDepth), y2);
      ctx.stroke();
    },
    drawTriangle(screen, x1, y1, x2, y2, x3, y3, color, zDepth) {
      const ctx = getCtx(screen);
      if (!ctx) return;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(shiftX(screen, x1, zDepth), y1);
      ctx.lineTo(shiftX(screen, x2, zDepth), y2);
      ctx.lineTo(shiftX(screen, x3, zDepth), y3);
      ctx.closePath();
      ctx.fill();
    },
    drawText(screen, x, y, text, color = '#f8fafc', sizePx = 12, align = 'left', zDepth) {
      const ctx = getCtx(screen);
      if (!ctx) return;
      ctx.fillStyle = color;
      ctx.font = `600 ${sizePx}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = align;
      ctx.textBaseline = 'top';
      ctx.fillText(String(text), shiftX(screen, x, zDepth), y);
    },
    drawPixel(screen, x, y, color, zDepth) {
      const ctx = getCtx(screen);
      if (!ctx) return;
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(shiftX(screen, x, zDepth)), Math.round(y), 1, 1);
    },
    drawSprite(screen, sprite, x, y, pixelScale = 2, zDepth = 0, flipX = false) {
      if (!sprite || !Array.isArray(sprite.rows)) return;
      const ctx = getCtx(screen);
      if (!ctx) return;
      const baseX = Math.round(shiftX(screen, x, zDepth));
      const baseY = Math.round(y);
      const scale = Math.max(1, Math.round(pixelScale));
      for (let r = 0; r < sprite.rows.length; r++) {
        const row = sprite.rows[r];
        for (let c = 0; c < row.length; c++) {
          const ch = row[flipX ? row.length - 1 - c : c];
          const color = sprite.palette[ch];
          if (!color) continue;
          ctx.fillStyle = color;
          ctx.fillRect(baseX + c * scale, baseY + r * scale, scale, scale);
        }
      }
    },
  };

  const gfx: GfxApi = {
    TOP_WIDTH: 400,
    TOP_HEIGHT: 240,
    BOTTOM_WIDTH: 320,
    BOTTOM_HEIGHT: 240,
    initDefault() {
      c2d.clear(GFX_TOP, '#020617');
      c2d.clear(GFX_BOTTOM, '#0f172a');
    },
    set3D(enabled: boolean) {
      stereoscopyEnabled = Boolean(enabled);
    },
    flushBuffers() {
      // Immediate HTML5 canvas backing; kept for libctru source compatibility
    },
    swapBuffers() {
      // Immediate HTML5 canvas backing; kept for libctru source compatibility
    },
    getContext: getCtx,
    getWidth: (screen) => SCREEN_DIMS[screen].width,
    getHeight: (screen) => SCREEN_DIMS[screen].height,
  };

  const hid: HidApi = {
    scanInput() {
      prevMask = heldMask;
      heldMask = hidBridge.getMask();
      downMask = (heldMask & ~prevMask) >>> 0;
      upMask = (prevMask & ~heldMask) >>> 0;
    },
    keysHeld: () => heldMask,
    keysDown: () => downMask,
    keysUp: () => upMask,
    touchRead: () => hidBridge.getTouch(),
    isHeld: (bit) => (heldMask & bit) !== 0,
    isDown: (bit) => (downMask & bit) !== 0,
    isUp: (bit) => (upMask & bit) !== 0,
  };

  const ndsp: NdspApi = {
    playTone(freqHz, durationMs = 80, wave = 'triangle', gain = 0.2) {
      soundEngine.playTone(freqHz, Math.max(0.015, durationMs / 1000), wave, Math.min(0.45, Math.max(0.01, gain)));
    },
    playSFX(preset) {
      switch (preset) {
        case 'confirm':
          soundEngine.playConfirm();
          break;
        case 'error':
          soundEngine.playError();
          break;
        case 'laser':
          soundEngine.playTone(940, 0.06, 'square', 0.14);
          break;
        case 'hit':
          soundEngine.playTone(175, 0.11, 'sawtooth', 0.18);
          break;
        case 'coin':
          soundEngine.playTone(987.77, 0.055, 'triangle', 0.2);
          window.setTimeout(() => soundEngine.playTone(1318.51, 0.12, 'triangle', 0.2), 55);
          break;
        case 'jump':
          soundEngine.playTone(330, 0.04, 'square', 0.14);
          window.setTimeout(() => soundEngine.playTone(520, 0.07, 'square', 0.14), 35);
          break;
      }
    },
  };

  const mountedRomfs = host.romfsFiles ?? {};
  const normalizeAssetPath = (raw: string) => raw.replace(/^romfs:\/*/, '').replace(/^\/+/, '');
  const spriteCache = new Map<string, CtrSpriteAsset>();

  const romfs: RomFsApi = {
    list() {
      return Object.keys(mountedRomfs).sort();
    },
    exists(path: string) {
      return Object.prototype.hasOwnProperty.call(mountedRomfs, normalizeAssetPath(path));
    },
    readText(path: string) {
      const key = normalizeAssetPath(path);
      if (!Object.prototype.hasOwnProperty.call(mountedRomfs, key)) {
        throw new Error(`RomFS asset not found on NAND: romfs:/${key}`);
      }
      return mountedRomfs[key];
    },
    readJson<T>(path: string): T {
      const text = romfs.readText(path);
      return JSON.parse(text) as T;
    },
    readSprite(path: string): CtrSpriteAsset {
      const key = normalizeAssetPath(path);
      const cached = spriteCache.get(key);
      if (cached) return cached;
      const spr = parseSpriteAsset(romfs.readText(key));
      spriteCache.set(key, spr);
      return spr;
    },
  };

  const fs: FsSaveApi = {
    write(data) {
      host.writeSaveRaw(host.titleId, JSON.stringify(data));
    },
    read<T>(fallback: T): T {
      const raw = host.readSaveRaw(host.titleId);
      if (!raw) return fallback;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    },
    remove() {
      host.writeSaveRaw(host.titleId, null);
    },
  };

  const os: OsApi = {
    get3DSliderState: () => host.getDepth3D(),
    getTime: () => Date.now(),
    getTitleId: () => host.titleId,
    getVersion: () => 'libctr 1.0.0',
  };

  const svc: SvcApi = {
    allocHeap(label: string, bytes: number) {
      const key = `${host.titleId}:${label}`;
      allocatedHeapIds.add(key);
      return fcram.allocateHomebrewHeap(key, label, bytes);
    },
    freeHeap(label: string) {
      const key = `${host.titleId}:${label}`;
      allocatedHeapIds.delete(key);
      fcram.freeHomebrewHeap(key);
    },
    getFcramStats() {
      const snap = fcram.getSnapshot();
      return {
        totalBytes: snap.totalFcramBytes,
        usedBytes: snap.usedFcramBytes,
        freeBytes: snap.freeFcramBytes,
      };
    },
  };

  const consolePrint = (screen: ScreenId, line: string) => {
    const arr = consoleLines[screen];
    arr.push(line);
    if (arr.length > 14) arr.shift();
  };

  const consoleClear = (screen?: ScreenId) => {
    if (screen === undefined) {
      consoleLines[GFX_TOP] = [];
      consoleLines[GFX_BOTTOM] = [];
    } else {
      consoleLines[screen] = [];
    }
  };

  const renderConsoleOverlay = () => {
    ([GFX_TOP, GFX_BOTTOM] as ScreenId[]).forEach((s) => {
      const lines = consoleLines[s];
      if (lines.length === 0) return;
      lines.forEach((txt, i) => {
        c2d.drawText(s, 8, 8 + i * 15, txt, '#e2e8f0', 11, 'left', 0);
      });
    });
  };

  const dispose = () => {
    for (const key of allocatedHeapIds) {
      fcram.freeHomebrewHeap(key);
    }
    allocatedHeapIds.clear();
  };

  return {
    gfx,
    c2d,
    hid,
    ndsp,
    fs,
    romfs,
    os,
    svc,
    keys: HID_KEYS,
    aptMainLoop: () => host.isRunning(),
    consolePrint,
    consoleClear,
    renderConsoleOverlay,
    dispose,
  };
}

/**
 * Compiles developer JS code against the libctr ABI environment.
 * Supports both top-level functions (init/update/drawTop/drawBottom/onFrame)
 * and explicit `return { init, update, drawTop, drawBottom }`.
 */
export function compileHomebrewCode(source: string, ctr: LibCtrRuntime): HomebrewProgramHooks {
  const wrapped = `
    "use strict";
    const GFX_TOP = 0;
    const GFX_BOTTOM = 1;
    const TOP_WIDTH = 400;
    const TOP_HEIGHT = 240;
    const BOTTOM_WIDTH = 320;
    const BOTTOM_HEIGHT = 240;
    const KEY_A = ${HID_KEYS.KEY_A};
    const KEY_B = ${HID_KEYS.KEY_B};
    const KEY_SELECT = ${HID_KEYS.KEY_SELECT};
    const KEY_START = ${HID_KEYS.KEY_START};
    const KEY_DRIGHT = ${HID_KEYS.KEY_DRIGHT};
    const KEY_DLEFT = ${HID_KEYS.KEY_DLEFT};
    const KEY_DUP = ${HID_KEYS.KEY_DUP};
    const KEY_DDOWN = ${HID_KEYS.KEY_DDOWN};
    const KEY_R = ${HID_KEYS.KEY_R};
    const KEY_L = ${HID_KEYS.KEY_L};
    const KEY_X = ${HID_KEYS.KEY_X};
    const KEY_Y = ${HID_KEYS.KEY_Y};
    const KEY_TOUCH = ${HID_KEYS.KEY_TOUCH};
    const { gfx, c2d, hid, ndsp, fs, romfs, os, svc, aptMainLoop, consolePrint, consoleClear } = ctr;
    const gfxInitDefault = () => gfx.initDefault();
    const gfxSet3D = (v) => gfx.set3D(v);
    const gfxFlushBuffers = () => gfx.flushBuffers();
    const gfxSwapBuffers = () => gfx.swapBuffers();
    const gfxGetContext = (s) => gfx.getContext(s);
    const hidScanInput = () => hid.scanInput();
    const hidKeysHeld = () => hid.keysHeld();
    const hidKeysDown = () => hid.keysDown();
    const hidKeysUp = () => hid.keysUp();
    const hidTouchRead = () => hid.touchRead();
    const osGet3DSliderState = () => os.get3DSliderState();
    const osGetTime = () => os.getTime();
    const C2D_Clear = (s, c) => c2d.clear(s, c);
    const C2D_SetDepth = (d) => c2d.setDepth(d);
    const C2D_DrawRect = (s, x, y, w, h, c, z) => c2d.drawRect(s, x, y, w, h, c, z);
    const C2D_DrawCircle = (s, x, y, r, c, z) => c2d.drawCircle(s, x, y, r, c, z);
    const C2D_DrawLine = (s, x1, y1, x2, y2, c, w, z) => c2d.drawLine(s, x1, y1, x2, y2, c, w, z);
    const C2D_DrawTriangle = (s, x1, y1, x2, y2, x3, y3, c, z) => c2d.drawTriangle(s, x1, y1, x2, y2, x3, y3, c, z);
    const C2D_DrawText = (s, x, y, t, c, sz, al, z) => c2d.drawText(s, x, y, t, c, sz, al, z);
    const C2D_DrawSprite = (s, spr, x, y, sc, z, fx) => c2d.drawSprite(s, spr, x, y, sc, z, fx);
    const ndspPlayTone = (f, d, w, g) => ndsp.playTone(f, d, w, g);
    const ndspPlaySFX = (p) => ndsp.playSFX(p);
    const fsSaveWrite = (d) => fs.write(d);
    const fsSaveRead = (fb) => fs.read(fb);
    const romfsList = () => romfs.list();
    const romfsExists = (p) => romfs.exists(p);
    const romfsReadText = (p) => romfs.readText(p);
    const romfsReadJson = (p) => romfs.readJson(p);
    const romfsReadSprite = (p) => romfs.readSprite(p);
    const svcAllocHeap = (l, b) => svc.allocHeap(l, b);

    ${source}

    return {
      init: typeof init === 'function' ? init : undefined,
      update: typeof update === 'function' ? update : undefined,
      drawTop: typeof drawTop === 'function' ? drawTop : undefined,
      drawBottom: typeof drawBottom === 'function' ? drawBottom : undefined,
      onFrame: typeof onFrame === 'function' ? onFrame : undefined,
      onExit: typeof onExit === 'function' ? onExit : undefined,
    };
  `;

  const factory = new Function('ctr', wrapped) as (runtime: LibCtrRuntime) => HomebrewProgramHooks;
  const hooks = factory(ctr);
  if (!hooks || typeof hooks !== 'object') {
    throw new Error('Program must expose init/update/drawTop/drawBottom or return a hooks object.');
  }
  return hooks;
}
