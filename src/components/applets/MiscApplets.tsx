import React, { useEffect, useState } from 'react';
import {
  MiiProfile,
  SupportedLanguage,
  UserSaveData,
} from '../../nand/types';
import { getLocalizedTitle, getTranslations } from '../../i18n/translations';
import { nandDriver } from '../../nand/idbStorage';
import { CtrSpriteAsset, parseSpriteAsset } from '../../nand/ncch';
import { CtrSpritePreview } from '../CtrSpritePreview';
import { AlertTriangle, Globe, HardDrive } from 'lucide-react';

/* ==================== MII MAKER & PLAZA ==================== */
export const MiiMakerApplet: React.FC<{
  screen: 'top' | 'bottom';
  userData: UserSaveData;
  language?: SupportedLanguage;
  onUpdateUserData: (next: UserSaveData) => Promise<void>;
  onExit: () => void;
}> = ({ screen, userData, language, onUpdateUserData, onExit }) => {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);
  const safeIdx = Math.min(selectedIdx, Math.max(0, userData.miis.length - 1));
  const selectedMii = userData.miis[safeIdx] ?? userData.miis[0];
  const t = getTranslations(language);

  if (screen === 'top') {
    return (
      <div className="w-full h-full bg-gradient-to-b from-sky-100 to-emerald-50 text-slate-900 p-4 flex flex-col justify-between select-none">
        <div className="flex justify-between items-center border-b border-sky-200 pb-1">
          <span className="text-xs font-bold font-display text-sky-900">{t.miiTitle}</span>
          <span className="text-[10px] font-mono text-sky-700">{userData.miis.length} Miis in FCRAM/NAND</span>
        </div>

        {selectedMii && (
          <div className="flex items-center gap-4 my-auto bg-white/85 rounded-xl p-3 border border-sky-200">
            <div className="w-16 h-16 rounded-2xl flex flex-col items-center justify-center relative border border-slate-200 bg-slate-50 shrink-0">
              <div
                className="w-8 h-8 rounded-full border border-slate-300 flex items-center justify-center"
                style={{ backgroundColor: selectedMii.skinTone }}
              >
                <div className="flex gap-1.5">
                  <span className="w-1 h-1.5 rounded-full bg-slate-900" />
                  <span className="w-1 h-1.5 rounded-full bg-slate-900" />
                </div>
              </div>
              <div
                className="w-10 h-4 rounded-t-lg mt-0.5"
                style={{ backgroundColor: selectedMii.shirtColor }}
              />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">{selectedMii.name}</div>
              <div className="text-[11px] text-slate-600 mt-0.5">&quot;{selectedMii.greeting}&quot;</div>
            </div>
          </div>
        )}

        <div className="text-[10px] text-sky-800">Mii characters cached in FCRAM &amp; persisted to /data/&lt;ID0&gt;/extdata/</div>
      </div>
    );
  }

  const addMii = async () => {
    const trimmed = newName.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      const colors = ['#0284c7', '#10b981', '#e11d48', '#d97706', '#6366f1'];
      const mii: MiiProfile = {
        id: `mii-${Date.now()}`,
        name: trimmed,
        shirtColor: colors[userData.miis.length % colors.length],
        skinTone: '#fde6d0',
        hairColor: '#1e293b',
        hairStyle: 'spiky',
        favorite: false,
        greeting: 'Joined via CTR-SIM Mii Maker!',
      };
      await onUpdateUserData({ ...userData, miis: [...userData.miis, mii] });
      setNewName('');
      setSelectedIdx(userData.miis.length);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full h-full bg-white text-slate-900 p-2.5 flex flex-col justify-between">
      <div className="grid grid-cols-3 gap-1.5 overflow-y-auto thin-scroll max-h-28">
        {userData.miis.map((m, idx) => (
          <button
            key={m.id}
            onClick={() => setSelectedIdx(idx)}
            className={`px-2 py-1.5 rounded-lg border text-[10px] font-semibold truncate cursor-pointer ${
              idx === safeIdx ? 'bg-sky-600 text-white border-sky-600' : 'bg-slate-50 text-slate-700 border-slate-200'
            }`}
          >
            {m.name}
          </button>
        ))}
      </div>

      <div className="flex gap-1.5 my-1">
        <input
          type="text"
          maxLength={12}
          placeholder={`${t.miiName}...`}
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void addMii();
            }
          }}
          className="flex-1 px-2 py-1 rounded border border-slate-300 text-xs"
        />
        <button
          onClick={() => void addMii()}
          disabled={saving || !newName.trim()}
          className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white text-[10px] font-semibold cursor-pointer"
        >
          {t.miiSaveMii}
        </button>
      </div>

      <div className="flex justify-end">
        <button
          onClick={onExit}
          className="px-3 py-1 rounded bg-slate-800 text-white text-[10px] font-semibold cursor-pointer"
        >
          {t.returnHome}
        </button>
      </div>
    </div>
  );
};

/* ==================== SHARED ROMFS STATE FOR INFO APPLETS ==================== */
interface BrowserPage {
  url: string;
  title: string;
  body: string[];
}

interface CameraTargetMode {
  id: string;
  label: string;
  leftLabel: string;
  rightLabel: string;
  accent: string;
}

interface HealthManualAsset {
  header: string;
  titleId: string;
  importantNotice: string;
  bullets: string[];
}

interface SharedSimpleRomfsState {
  kind: string | null;
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  browserPages: BrowserPage[];
  browserPageIdx: number;
  cameraModes: CameraTargetMode[];
  cameraModeIdx: number;
  cameraReticle: CtrSpriteAsset | null;
  healthManual: HealthManualAsset | null;
  healthEmblem: CtrSpriteAsset | null;
}

const simpleRomfsState: SharedSimpleRomfsState = {
  kind: null,
  status: 'loading',
  error: null,
  browserPages: [],
  browserPageIdx: 0,
  cameraModes: [],
  cameraModeIdx: 0,
  cameraReticle: null,
  healthManual: null,
  healthEmblem: null,
};

const simpleListeners = new Set<() => void>();
function emitSimpleUpdate() {
  simpleListeners.forEach((fn) => fn());
}

const KIND_TITLE_IDS: Record<'health-safety' | 'camera-ar' | 'browser', string> = {
  'health-safety': '0004001000021300',
  'camera-ar': '0004001000021400',
  browser: '0004003000008C02',
};

/* ==================== HEALTH & SAFETY / CAMERA / BROWSER ==================== */
export const SimpleInfoApplet: React.FC<{
  kind: 'health-safety' | 'camera-ar' | 'browser';
  screen: 'top' | 'bottom';
  depth3D: number;
  language?: SupportedLanguage;
  onExit: () => void;
}> = ({ kind, screen, depth3D, language, onExit }) => {
  const [, setTick] = useState(0);
  const t = getTranslations(language);
  const titleMeta = getLocalizedTitle(kind, language);

  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    simpleListeners.add(fn);
    return () => {
      simpleListeners.delete(fn);
    };
  }, []);

  // Top screen loads the applet's RomFS assets directly from CTRNAND FAT16
  useEffect(() => {
    if (screen !== 'top') return;
    let cancelled = false;
    simpleRomfsState.kind = kind;
    simpleRomfsState.status = 'loading';
    simpleRomfsState.error = null;
    emitSimpleUpdate();

    void (async () => {
      try {
        const tid = KIND_TITLE_IDS[kind];
        const romfs = await nandDriver.readTitleRomFsFromNand(tid);
        if (cancelled) return;
        if (!romfs) {
          throw new Error(
            `RomFS section not found in ctrnand:/title/${tid.slice(0, 8)}/${tid.slice(8)}/content/00000000.app`
          );
        }

        if (kind === 'browser') {
          const raw = romfs['pages.json'];
          if (!raw) throw new Error('Missing RomFS asset: pages.json');
          const parsed = JSON.parse(raw) as { pages?: BrowserPage[] };
          if (!parsed.pages || parsed.pages.length === 0) {
            throw new Error('RomFS pages.json contains zero pages');
          }
          simpleRomfsState.browserPages = parsed.pages;
          simpleRomfsState.browserPageIdx = 0;
        } else if (kind === 'camera-ar') {
          const rawTargets = romfs['targets.json'];
          const rawReticle = romfs['reticle.spr'];
          if (!rawTargets || !rawReticle) {
            throw new Error('Missing RomFS asset: targets.json or reticle.spr');
          }
          const parsed = JSON.parse(rawTargets) as { modes?: CameraTargetMode[] };
          simpleRomfsState.cameraModes = parsed.modes ?? [];
          simpleRomfsState.cameraModeIdx = 0;
          simpleRomfsState.cameraReticle = parseSpriteAsset(rawReticle);
        } else {
          const rawManual = romfs['manual.json'];
          if (!rawManual) throw new Error('Missing RomFS asset: manual.json');
          simpleRomfsState.healthManual = JSON.parse(rawManual) as HealthManualAsset;
          simpleRomfsState.healthEmblem = romfs['emblem.spr']
            ? parseSpriteAsset(romfs['emblem.spr'])
            : null;
        }

        simpleRomfsState.status = 'ready';
        emitSimpleUpdate();
      } catch (err) {
        if (cancelled) return;
        simpleRomfsState.status = 'error';
        simpleRomfsState.error = err instanceof Error ? err.message : 'Failed reading RomFS from NAND';
        emitSimpleUpdate();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [kind, screen]);

  if (simpleRomfsState.status === 'loading') {
    return (
      <div className="w-full h-full bg-slate-950 text-sky-300 flex flex-col items-center justify-center gap-2 font-mono text-xs select-none">
        <HardDrive className="w-5 h-5 animate-pulse" />
        <span>Mounting RomFS from NAND ({KIND_TITLE_IDS[kind]})...</span>
      </div>
    );
  }

  if (simpleRomfsState.status === 'error') {
    if (screen === 'top') {
      return (
        <div className="w-full h-full bg-slate-950 text-rose-100 p-4 flex flex-col justify-between font-mono select-none">
          <div className="flex items-center gap-2 text-rose-400 font-bold text-xs border-b border-rose-900 pb-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>ErrDisp · FS:RomFS Read Fault</span>
          </div>
          <div className="p-2.5 rounded bg-rose-950/60 border border-rose-700/60 text-[10.5px] text-rose-200 break-words">
            {simpleRomfsState.error}
          </div>
          <div className="text-[9.5px] text-slate-400">
            Title {KIND_TITLE_IDS[kind]} could not mount its RomFS assets from CTRNAND FAT16.
          </div>
        </div>
      );
    }
    return (
      <div className="w-full h-full bg-slate-900 text-slate-200 p-3 flex flex-col justify-between font-mono">
        <div className="text-xs font-semibold text-rose-300">RomFS Asset Missing</div>
        <button onClick={onExit} className="w-full py-1.5 rounded bg-slate-800 text-white text-xs font-semibold cursor-pointer">
          {t.returnHome}
        </button>
      </div>
    );
  }

  if (kind === 'camera-ar') {
    const mode = simpleRomfsState.cameraModes[simpleRomfsState.cameraModeIdx] ?? {
      id: 'default',
      label: 'Stereo Viewfinder',
      leftLabel: 'L-EYE',
      rightLabel: 'R-EYE',
      accent: '#ec4899',
    };
    if (screen === 'top') {
      return (
        <div className="w-full h-full bg-slate-950 text-white p-4 flex flex-col justify-between relative overflow-hidden select-none">
          <div className="text-[10px] font-mono flex justify-between" style={{ color: mode.accent }}>
            <span>{mode.label.toUpperCase()}</span>
            <span>3D: {Math.round(depth3D * 100)}% · ROMFS</span>
          </div>
          <div className="flex items-center justify-center gap-6 my-auto">
            <div
              className="w-16 h-16 rounded-full border-4 flex flex-col items-center justify-center text-[10px] font-mono gap-1"
              style={{ borderColor: mode.accent, transform: `translateX(${-depth3D * 12}px)` }}
            >
              {simpleRomfsState.cameraReticle && (
                <CtrSpritePreview sprite={simpleRomfsState.cameraReticle} pixelSize={3} />
              )}
              <span>{mode.leftLabel}</span>
            </div>
            <div
              className="w-16 h-16 rounded-full border-4 border-sky-400/80 flex flex-col items-center justify-center text-[10px] font-mono gap-1"
              style={{ transform: `translateX(${depth3D * 12}px)` }}
            >
              {simpleRomfsState.cameraReticle && (
                <CtrSpritePreview sprite={simpleRomfsState.cameraReticle} pixelSize={3} />
              )}
              <span>{mode.rightLabel}</span>
            </div>
          </div>
          <div className="text-[9.5px] font-mono text-slate-400 text-center">
            Loaded targets.json &amp; reticle.spr from CTRNAND 00040010/00021400
          </div>
        </div>
      );
    }
    return (
      <div className="w-full h-full bg-slate-900 text-slate-200 p-3 flex flex-col justify-between select-none">
        <div>
          <div className="text-xs font-semibold mb-2">{titleMeta.fullName}</div>
          <div className="space-y-1">
            {simpleRomfsState.cameraModes.map((m, idx) => (
              <button
                key={m.id}
                onClick={() => {
                  simpleRomfsState.cameraModeIdx = idx;
                  emitSimpleUpdate();
                }}
                className={`w-full px-2.5 py-1.5 rounded text-left text-[10.5px] font-mono border cursor-pointer ${
                  idx === simpleRomfsState.cameraModeIdx
                    ? 'bg-pink-600/30 border-pink-400 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <button onClick={onExit} className="w-full py-1.5 rounded bg-slate-800 text-xs font-semibold cursor-pointer">
          {t.returnHome}
        </button>
      </div>
    );
  }

  if (kind === 'browser') {
    const activePage = simpleRomfsState.browserPages[simpleRomfsState.browserPageIdx] ?? simpleRomfsState.browserPages[0];
    if (screen === 'top') {
      return (
        <div className="w-full h-full bg-white text-slate-900 p-3.5 flex flex-col justify-between select-none">
          <div className="bg-slate-100 rounded px-2 py-1 text-[10px] font-mono text-sky-800 border border-slate-200 flex items-center gap-1.5 truncate">
            <Globe className="w-3 h-3 shrink-0" />
            <span className="truncate">{activePage?.url}</span>
          </div>
          <div className="my-auto space-y-1.5">
            <div className="text-sm font-bold font-display text-sky-800">{activePage?.title}</div>
            <div className="space-y-1 text-[10px] text-slate-700 leading-relaxed">
              {activePage?.body.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
          </div>
          <div className="text-[9.5px] font-mono text-slate-400">
            Read from romfs:/pages.json (0004003000008C02)
          </div>
        </div>
      );
    }
    return (
      <div className="w-full h-full bg-slate-50 text-slate-800 p-3 flex flex-col justify-between select-none">
        <div>
          <div className="text-xs font-semibold mb-1.5">{titleMeta.shortName} · Bookmarks (RomFS)</div>
          <div className="space-y-1">
            {simpleRomfsState.browserPages.map((pg, idx) => (
              <button
                key={pg.url}
                onClick={() => {
                  simpleRomfsState.browserPageIdx = idx;
                  emitSimpleUpdate();
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded border text-[10px] cursor-pointer ${
                  idx === simpleRomfsState.browserPageIdx
                    ? 'bg-sky-600 text-white border-sky-600 font-semibold'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="truncate">{pg.title}</div>
                <div className="text-[8.5px] font-mono opacity-80 truncate">{pg.url}</div>
              </button>
            ))}
          </div>
        </div>
        <button onClick={onExit} className="w-full py-1.5 rounded bg-slate-800 text-white text-xs font-semibold cursor-pointer">
          {t.returnHome}
        </button>
      </div>
    );
  }

  // health-safety
  const manual = simpleRomfsState.healthManual;
  if (screen === 'top') {
    return (
      <div className="w-full h-full bg-amber-50 text-slate-900 p-4 flex flex-col justify-between select-none">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-bold font-display text-amber-900">{manual?.header ?? t.healthTitle}</div>
          {simpleRomfsState.healthEmblem && (
            <CtrSpritePreview sprite={simpleRomfsState.healthEmblem} pixelSize={3} />
          )}
        </div>
        <div className="space-y-1 text-[10.5px] text-slate-700 leading-relaxed">
          <p className="font-semibold text-amber-950">{manual?.importantNotice ?? t.healthWarning}</p>
          {(manual?.bullets ?? []).map((b, idx) => (
            <p key={idx}>• {b}</p>
          ))}
        </div>
        <div className="text-[9.5px] font-mono text-amber-800">
          Loaded manual.json + emblem.spr · TID: {manual?.titleId ?? '0004001000021300'}
        </div>
      </div>
    );
  }
  return (
    <div className="w-full h-full bg-white text-slate-800 p-3 flex flex-col justify-between select-none">
      <div className="text-xs font-semibold">{t.healthTitle}</div>
      <p className="text-[11px] text-slate-500">
        {manual?.importantNotice ?? t.healthNandInfo}
      </p>
      <button onClick={onExit} className="w-full py-1.5 rounded bg-slate-800 text-white text-xs font-semibold cursor-pointer">
        {t.returnHome}
      </button>
    </div>
  );
};
