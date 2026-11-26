import React, { useMemo, useRef, useState } from 'react';
import { CtrNandArchiveData, UserSaveData } from '../../nand/types';
import {
  base64ToBytes,
  build3dsxBinary,
  normalizeHomebrewTitleId,
  parse3dsxBinary,
  Parsed3dsxBinary,
} from '../../sdk/abi3dsx';
import { SAMPLE_HOMEBREW_APPS } from '../../sdk/samples';
import { HomebrewRuntime } from '../../sdk/HomebrewRuntime';
import { soundEngine } from '../../audio/soundEngine';
import {
  BookOpen,
  CheckCircle2,
  Code2,
  Download,
  Gamepad2,
  HardDriveDownload,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';

interface HomebrewLauncherAppletProps {
  screen: 'top' | 'bottom';
  ctrNand: CtrNandArchiveData;
  userData: UserSaveData;
  depth3D: number;
  onInstallHomebrew: (binary3dsx: Uint8Array) => Promise<void>;
  onUninstallHomebrew: (titleId: string) => Promise<void>;
  onWriteSave: (titleId: string, rawJson: string | null) => void;
  onLaunchInstalled: (titleId: string) => void;
  onExit: () => void;
}

type LauncherTab = 'games' | 'devkit' | 'docs';

interface SharedLauncherUiState {
  tab: LauncherTab;
  selectedSampleIdx: number;
  runningTestProgram: Parsed3dsxBinary | null;
  editorTitle: string;
  editorAuthor: string;
  editorColor: string;
  editorCode: string;
  statusBanner: string | null;
}

const DEFAULT_STARTER_CODE = `// Custom libctr 3DS Game Template
let x = 200;
let y = 120;
let score = 0;

function init() {
  gfxInitDefault();
  score = fsSaveRead({ score: 0 }).score || 0;
}

function update(ctr, dt) {
  hidScanInput();
  const held = hidKeysHeld();
  if (held & KEY_DLEFT) x -= 180 * dt;
  if (held & KEY_DRIGHT) x += 180 * dt;
  if (held & KEY_DUP) y -= 180 * dt;
  if (held & KEY_DDOWN) y += 180 * dt;

  const touch = hidTouchRead();
  if (touch.touched) {
    x = (touch.px / 320) * 400;
    y = touch.py;
  }

  if (hid.isDown(KEY_A)) {
    score += 1;
    ndspPlaySFX('coin');
    fsSaveWrite({ score });
  }
}

function drawTop(c2d) {
  c2d.clear(GFX_TOP, '#0f172a');
  c2d.drawCircle(GFX_TOP, x, y, 16, '#38bdf8', 1.6);
  c2d.drawText(GFX_TOP, 12, 10, 'CUSTOM 3DSX · SCORE: ' + score, '#f8fafc', 12, 'left', 1.2);
}

function drawBottom(c2d) {
  c2d.clear(GFX_BOTTOM, '#1e293b');
  c2d.drawText(GFX_BOTTOM, 160, 104, 'TOUCH OR PRESS A / D-PAD', '#38bdf8', 11, 'center');
}
`;

// Shared UI state so top & bottom screens stay synchronized inside ConsoleShell
const sharedState: SharedLauncherUiState = {
  tab: 'games',
  selectedSampleIdx: 0,
  runningTestProgram: null,
  editorTitle: 'My 3DS Game',
  editorAuthor: 'Homebrew Dev',
  editorColor: '#0ea5e9',
  editorCode: DEFAULT_STARTER_CODE,
  statusBanner: null,
};

const listeners = new Set<() => void>();
function emitUiUpdate() {
  listeners.forEach((fn) => fn());
}

export const HomebrewLauncherApplet: React.FC<HomebrewLauncherAppletProps> = ({
  screen,
  ctrNand,
  userData,
  depth3D,
  onInstallHomebrew,
  onUninstallHomebrew,
  onWriteSave,
  onLaunchInstalled,
  onExit,
}) => {
  const [, setTick] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);

  React.useEffect(() => {
    return () => {
      if (screen === 'top') {
        sharedState.runningTestProgram = null;
      }
    };
  }, [screen]);

  const installedHomebrewList = useMemo(() => {
    const map = ctrNand.homebrewCode ?? {};
    const list: Parsed3dsxBinary[] = [];
    for (const b64 of Object.values(map)) {
      try {
        list.push(parse3dsxBinary(base64ToBytes(b64)));
      } catch {
        // skip invalid binaries
      }
    }
    return list;
  }, [ctrNand.homebrewCode]);

  const compiledSamples = useMemo(() => {
    return SAMPLE_HOMEBREW_APPS.map((s) => ({
      sample: s,
      parsed: parse3dsxBinary(build3dsxBinary(s.code, s.smdh)),
    }));
  }, []);

  // If currently test-running a compiled binary inside DevKit/Launcher
  if (sharedState.runningTestProgram) {
    const prog = sharedState.runningTestProgram;
    return (
      <HomebrewRuntime
        screen={screen}
        program={prog}
        depth3D={depth3D}
        initialSaveRaw={userData.homebrewSaves?.[prog.smdh.titleId]}
        onWriteSave={onWriteSave}
        isTestRun
        onExit={() => {
          soundEngine.playBack();
          sharedState.runningTestProgram = null;
          emitUiUpdate();
        }}
      />
    );
  }

  const activeSample = compiledSamples[sharedState.selectedSampleIdx] ?? compiledSamples[0];

  // ==================== TOP SCREEN ====================
  if (screen === 'top') {
    if (sharedState.tab === 'docs') {
      return (
        <div className="w-full h-full bg-slate-950 text-slate-100 p-3.5 flex flex-col justify-between font-mono select-none">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div className="text-xs font-bold text-violet-300">3DSX BINARY & libctr ABI SPEC</div>
            <span className="text-[10px] text-slate-400">ARM11 / C2D / HID:USER</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[10px] my-auto">
            <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 space-y-1">
              <div className="text-sky-400 font-bold">.3DSX CONTAINER (44B HDR)</div>
              <div className="flex justify-between"><span>0x00</span><span className="text-emerald-300">&quot;3DSX&quot; Magic</span></div>
              <div className="flex justify-between"><span>0x0C</span><span className="text-slate-300">Flags (SMDH | JS)</span></div>
              <div className="flex justify-between"><span>0x10</span><span className="text-slate-300">codeSize / bssSize</span></div>
              <div className="flex justify-between"><span>0x20</span><span className="text-amber-300">SMDH Block (512B)</span></div>
              <div className="flex justify-between"><span>0x28</span><span className="text-slate-300">Code CRC32</span></div>
            </div>
            <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 space-y-1">
              <div className="text-violet-400 font-bold">HID_KEYS BITMASKS</div>
              <div className="flex justify-between"><span>KEY_A / KEY_B</span><span className="text-emerald-300">bit 0 / bit 1</span></div>
              <div className="flex justify-between"><span>SEL / START</span><span className="text-slate-300">bit 2 / bit 3</span></div>
              <div className="flex justify-between"><span>D-PAD R/L/U/D</span><span className="text-slate-300">bits 4..7</span></div>
              <div className="flex justify-between"><span>KEY_R / KEY_L</span><span className="text-amber-300">bit 8 / bit 9</span></div>
              <div className="flex justify-between"><span>X / Y / TOUCH</span><span className="text-slate-300">10 / 11 / 20</span></div>
            </div>
          </div>
          <div className="text-[10px] text-slate-400 flex items-center justify-between border-t border-slate-800 pt-1.5">
            <span>FAT16 Install: /title/00040000/&lt;TID_Low&gt;/content/</span>
            <span>Saves: /data/&lt;ID0&gt;/savedata/</span>
          </div>
        </div>
      );
    }

    if (sharedState.tab === 'devkit') {
      const targetTid = normalizeHomebrewTitleId(undefined, sharedState.editorTitle || 'Homebrew');
      return (
        <div className="w-full h-full bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-slate-100 p-4 flex flex-col justify-between select-none">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono text-sky-400 uppercase tracking-wider">CTR-SIM DevKit IDE</div>
              <div className="text-base font-bold text-white truncate max-w-[260px]">
                {sharedState.editorTitle || 'Untitled 3DSX'}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                TID: {targetTid} · Author: {sharedState.editorAuthor || 'Dev'}
              </div>
            </div>
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center font-mono font-black text-white text-lg shadow-lg border border-white/25"
              style={{ backgroundColor: sharedState.editorColor }}
            >
              3X
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-black/40 border border-slate-700/70 font-mono text-[10px] text-slate-300 space-y-1">
            <div>Lifecycle: <span className="text-sky-300">init(ctr)</span> · <span className="text-emerald-300">update(ctr, dt)</span> · <span className="text-amber-300">drawTop(c2d)</span> · <span className="text-violet-300">drawBottom(c2d)</span></div>
            <div>3DS Screens: Top <span className="text-white">400×240</span> (Z-parallax via 3D slider) · Bottom <span className="text-white">320×240</span> (Touch LCD)</div>
            <div>Install Target: <span className="text-emerald-300">CTRNAND FAT16 + ticket.db + HOME Menu</span></div>
          </div>

          {sharedState.statusBanner ? (
            <div className="px-2.5 py-1.5 rounded bg-emerald-950/80 border border-emerald-500/40 text-emerald-200 text-[10px] font-mono flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{sharedState.statusBanner}</span>
            </div>
          ) : (
            <div className="text-[10px] font-mono text-slate-400">
              Global console helper available: <span className="text-sky-300">window.CTR_SDK</span>
            </div>
          )}
        </div>
      );
    }

    // Default Top Screen: Selected Sample / Installed Title SMDH Preview
    const meta = activeSample.parsed.smdh;
    return (
      <div className="w-full h-full bg-gradient-to-br from-slate-950 via-slate-900 to-violet-950 text-slate-100 p-4 flex flex-col justify-between select-none">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-mono text-violet-300 uppercase tracking-wider">
              Homebrew Launcher · libctr v1.0
            </div>
            <div className="text-lg font-bold text-white truncate mt-0.5">{meta.longTitle}</div>
            <div className="text-xs text-slate-300 mt-0.5">
              Publisher: {meta.publisher} · {meta.version}
            </div>
          </div>
          <div
            className="w-14 h-14 rounded-2xl shrink-0 flex items-center justify-center font-mono font-black text-white text-xl shadow-lg border border-white/25"
            style={{ backgroundColor: meta.accentColor }}
          >
            3DSX
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-700/70 text-[11px] text-slate-200 leading-snug">
          {activeSample.sample.description}
        </div>

        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 border-t border-slate-800 pt-2">
          <span>TID: {meta.titleId} ({meta.productCode})</span>
          <span>
            {activeSample.parsed.totalBytes} B · CRC32 0x{activeSample.parsed.codeCrc32.toString(16).toUpperCase()}
          </span>
        </div>
      </div>
    );
  }

  // ==================== BOTTOM SCREEN ACTIONS ====================
  const handleCompileEditor = (): Uint8Array => {
    return build3dsxBinary(sharedState.editorCode, {
      shortTitle: sharedState.editorTitle,
      longTitle: sharedState.editorTitle,
      publisher: sharedState.editorAuthor,
      accentColor: sharedState.editorColor,
    });
  };

  const handleTestRunEditor = () => {
    try {
      const bin = handleCompileEditor();
      const parsed = parse3dsxBinary(bin);
      soundEngine.playConfirm();
      sharedState.runningTestProgram = parsed;
      sharedState.statusBanner = null;
      emitUiUpdate();
    } catch (err) {
      soundEngine.playError();
      sharedState.statusBanner = err instanceof Error ? err.message : 'Compile failed';
      emitUiUpdate();
    }
  };

  const handleInstallEditor = async () => {
    try {
      const bin = handleCompileEditor();
      await onInstallHomebrew(bin);
      soundEngine.playConfirm();
      const parsed = parse3dsxBinary(bin);
      sharedState.statusBanner = `Installed "${parsed.smdh.shortTitle}" (${parsed.smdh.titleId}) to HOME Menu!`;
      emitUiUpdate();
    } catch (err) {
      soundEngine.playError();
      sharedState.statusBanner = err instanceof Error ? err.message : 'Install failed';
      emitUiUpdate();
    }
  };

  const handleExport3dsx = () => {
    try {
      const bin = handleCompileEditor();
      const parsed = parse3dsxBinary(bin);
      const safeName = parsed.smdh.shortTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'homebrew';
      const blob = new Blob([bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer], {
        type: 'application/octet-stream',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeName}.3dsx`;
      a.click();
      URL.revokeObjectURL(url);
      soundEngine.playConfirm();
      sharedState.statusBanner = `Exported ${safeName}.3dsx (${bin.byteLength} bytes)`;
      emitUiUpdate();
    } catch (err) {
      soundEngine.playError();
      sharedState.statusBanner = err instanceof Error ? err.message : 'Export failed';
      emitUiUpdate();
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.name.toLowerCase().endsWith('.3dsx')) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const parsed = parse3dsxBinary(bytes);
        await onInstallHomebrew(bytes);
        sharedState.editorTitle = parsed.smdh.shortTitle;
        sharedState.editorAuthor = parsed.smdh.publisher;
        sharedState.editorColor = parsed.smdh.accentColor;
        sharedState.editorCode = parsed.code;
        sharedState.statusBanner = `Loaded & installed ${parsed.smdh.shortTitle}.3dsx!`;
        soundEngine.playConfirm();
      } else {
        const text = await file.text();
        const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 24) || 'Imported App';
        sharedState.editorTitle = baseName;
        sharedState.editorCode = text;
        sharedState.tab = 'devkit';
        sharedState.statusBanner = `Loaded ${file.name} into DevKit IDE.`;
        soundEngine.playConfirm();
      }
      emitUiUpdate();
    } catch (err) {
      soundEngine.playError();
      sharedState.statusBanner = err instanceof Error ? err.message : 'Failed to load file';
      emitUiUpdate();
    }
  };

  // ==================== BOTTOM SCREEN UI ====================
  return (
    <div className="w-full h-full bg-slate-900 text-slate-100 flex flex-col select-none text-xs">
      {/* Header Tabs */}
      <div className="flex items-center justify-between px-2 py-1.5 bg-slate-950 border-b border-slate-800 shrink-0 gap-1">
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'games', label: 'Titles', icon: Gamepad2 },
              { id: 'devkit', label: 'DevKit IDE', icon: Code2 },
              { id: 'docs', label: 'API / ABI', icon: BookOpen },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => {
                soundEngine.playCursorTick();
                sharedState.tab = id;
                emitUiUpdate();
              }}
              className={`px-2 py-1 rounded flex items-center gap-1 font-semibold cursor-pointer text-[11px] transition-colors ${
                sharedState.tab === id
                  ? 'bg-violet-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <button
          onClick={onExit}
          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold cursor-pointer"
        >
          HOME
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
        {sharedState.tab === 'games' && (
          <>
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Starter .3DSX Samples
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".3dsx,.js,.txt"
                onChange={(e) => void handleUploadFile(e)}
                className="hidden"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-semibold text-sky-300 flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                <span>Load .3dsx/.js</span>
              </button>
            </div>

            <div className="space-y-1.5">
              {compiledSamples.map(({ sample, parsed }, idx) => {
                const isSelected = sharedState.selectedSampleIdx === idx;
                const isInstalled = Boolean(ctrNand.homebrewCode?.[sample.smdh.titleId]);
                return (
                  <div
                    key={sample.id}
                    onClick={() => {
                      sharedState.selectedSampleIdx = idx;
                      emitUiUpdate();
                    }}
                    className={`p-2 rounded-lg border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-slate-800 border-violet-500/80'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-6 h-6 rounded-md shrink-0 flex items-center justify-center text-[9px] font-mono font-bold text-white"
                        style={{ backgroundColor: sample.smdh.accentColor }}
                      >
                        3X
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate text-[11px]">
                          {sample.smdh.shortTitle}
                        </div>
                        <div className="text-[9px] font-mono text-slate-400">
                          {sample.smdh.titleId} · {parsed.totalBytes} B
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          sharedState.editorTitle = sample.smdh.shortTitle;
                          sharedState.editorAuthor = sample.smdh.publisher;
                          sharedState.editorColor = sample.smdh.accentColor;
                          sharedState.editorCode = sample.code;
                          sharedState.tab = 'devkit';
                          emitUiUpdate();
                        }}
                        title="Open source in DevKit IDE"
                        className="px-1.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-[10px] font-mono cursor-pointer"
                      >
                        Edit
                      </button>
                      {!isInstalled && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            const bin = build3dsxBinary(sample.code, sample.smdh);
                            void onInstallHomebrew(bin).then(() => {
                              soundEngine.playConfirm();
                              sharedState.statusBanner = `Installed ${sample.smdh.shortTitle} to CTRNAND!`;
                              emitUiUpdate();
                            });
                          }}
                          title="Install .3dsx into CTRNAND FAT16 & HOME Menu"
                          className="p-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white cursor-pointer"
                        >
                          <HardDriveDownload className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          soundEngine.playConfirm();
                          sharedState.runningTestProgram = parsed;
                          emitUiUpdate();
                        }}
                        className="px-2 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-2.5 h-2.5 fill-current" />
                        <span>Run</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {installedHomebrewList.length > 0 && (
              <div className="pt-1 space-y-1">
                <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-400">
                  Installed in CTRNAND FAT16 ({installedHomebrewList.length})
                </div>
                {installedHomebrewList.map((prog) => (
                  <div
                    key={prog.smdh.titleId}
                    className="p-1.5 rounded-lg bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-white truncate">
                        {prog.smdh.shortTitle}
                      </div>
                      <div className="text-[9px] font-mono text-slate-400">
                        {prog.smdh.titleId} · code.3dsx
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => onLaunchInstalled(prog.smdh.titleId)}
                        className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-bold cursor-pointer"
                      >
                        Boot
                      </button>
                      <button
                        onClick={() => {
                          soundEngine.playBack();
                          void onUninstallHomebrew(prog.smdh.titleId);
                        }}
                        title="Uninstall Title & Delete Ticket"
                        className="p-1 rounded bg-rose-900/70 hover:bg-rose-700 text-rose-200 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {sharedState.tab === 'devkit' && (
          <div className="flex flex-col h-full gap-1.5">
            <div className="grid grid-cols-[1fr_90px_32px] gap-1.5 shrink-0">
              <input
                type="text"
                value={sharedState.editorTitle}
                onChange={(e) => {
                  sharedState.editorTitle = e.target.value;
                  emitUiUpdate();
                }}
                placeholder="Game Title"
                className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-white outline-none focus:border-sky-500"
              />
              <input
                type="text"
                value={sharedState.editorAuthor}
                onChange={(e) => {
                  sharedState.editorAuthor = e.target.value;
                  emitUiUpdate();
                }}
                placeholder="Author"
                className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-white outline-none focus:border-sky-500"
              />
              <input
                type="color"
                value={sharedState.editorColor}
                onChange={(e) => {
                  sharedState.editorColor = e.target.value;
                  emitUiUpdate();
                }}
                title="Tile Accent Color"
                className="w-8 h-6 rounded bg-slate-950 border border-slate-700 cursor-pointer p-0.5"
              />
            </div>

            <textarea
              value={sharedState.editorCode}
              onChange={(e) => {
                sharedState.editorCode = e.target.value;
                emitUiUpdate();
              }}
              spellCheck={false}
              className="flex-1 min-h-0 w-full p-2 rounded bg-slate-950 border border-slate-700 font-mono text-[10px] leading-relaxed text-emerald-300 outline-none focus:border-violet-500 resize-none"
            />

            <div className="flex items-center justify-between gap-1.5 shrink-0">
              <button
                onClick={handleExport3dsx}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>.3dsx</span>
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => void handleInstallEditor()}
                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <HardDriveDownload className="w-3 h-3" />
                  <span>Install to HOME</span>
                </button>
                <button
                  onClick={handleTestRunEditor}
                  className="px-2.5 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Run</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {sharedState.tab === 'docs' && (
          <div className="space-y-1.5 font-mono text-[10px] text-slate-300">
            <div className="p-2 rounded bg-slate-950 border border-slate-800">
              <div className="text-sky-400 font-bold mb-0.5">GRAPHICS &amp; SPRITES (Top 400×240, Bottom 320×240)</div>
              <div>c2d.clear(GFX_TOP, '#020617') · c2d.drawRect(s, x, y, w, h, col, z?)</div>
              <div>c2d.drawCircle(s, x, y, r, col, z?) · c2d.drawSprite(s, spr, x, y, scale?, z?)</div>
              <div>c2d.drawText(s, x, y, str, col?, px?, align?, z?) · gfxGetContext(s)</div>
            </div>
            <div className="p-2 rounded bg-slate-950 border border-slate-800">
              <div className="text-violet-400 font-bold mb-0.5">INPUT &amp; NCCH ROMFS ASSETS</div>
              <div>hidScanInput() · hidKeysHeld() · hidKeysDown() · hidTouchRead() · osGet3DSliderState()</div>
              <div>romfsList() · romfsReadText(name) · romfsReadJson(name) · romfsReadSprite(name)</div>
            </div>
            <div className="p-2 rounded bg-slate-950 border border-slate-800">
              <div className="text-emerald-400 font-bold mb-0.5">AUDIO, CTRNAND SAVES &amp; FCRAM</div>
              <div>ndspPlayTone(freq, ms, wave?, gain?) · ndspPlaySFX('coin'|'laser'|'hit')</div>
              <div>fsSaveWrite(obj) · fsSaveRead(fallback) · svcAllocHeap(name, bytes)</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
