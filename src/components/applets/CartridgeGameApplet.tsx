import React, { useEffect, useState } from 'react';
import { SupportedLanguage, UserSaveData } from '../../nand/types';
import { getTranslations } from '../../i18n/translations';
import { nandDriver } from '../../nand/idbStorage';
import { DecodedNcchApp } from '../../nand/ncch';
import { build3dsxBinary, parse3dsxBinary, Parsed3dsxBinary } from '../../sdk/abi3dsx';
import { HomebrewRuntime } from '../../sdk/HomebrewRuntime';
import { AlertTriangle, HardDrive } from 'lucide-react';

interface CartridgeGameProps {
  screen: 'top' | 'bottom';
  userData: UserSaveData;
  depth3D?: number;
  language?: SupportedLanguage;
  onSaveHighScore: (score: number) => Promise<void>;
  onExit: () => void;
}

const STARBURST_TID = '0004000000030800';

interface SharedCartridgeLoadState {
  status: 'loading' | 'ready' | 'error';
  program: Parsed3dsxBinary | null;
  romfsFiles?: Record<string, string>;
  errorMsg: string | null;
}

let sharedCartridgeState: SharedCartridgeLoadState = {
  status: 'loading',
  program: null,
  romfsFiles: undefined,
  errorMsg: null,
};

const listeners = new Set<() => void>();
function emitUpdate() {
  listeners.forEach((fn) => fn());
}

function buildProgramFromNcch(ncch: DecodedNcchApp): Parsed3dsxBinary {
  if (!ncch.exefs || !ncch.exefs.code) {
    throw new Error(`NCCH ExeFS (.code) missing in /title/00040000/00030800/content/00000000.app`);
  }
  const bin = build3dsxBinary(ncch.exefs.code, {
    shortTitle: ncch.manifest.packageMeta.shortName,
    longTitle: ncch.manifest.packageMeta.fullName,
    publisher: ncch.manifest.packageMeta.publisher,
    titleId: ncch.manifest.packageMeta.titleId,
    productCode: ncch.manifest.packageMeta.productCode,
    version: 'v1.2.0',
    accentColor: '#0284c7',
    saveSupported: true,
  });
  return parse3dsxBinary(bin);
}

export const CartridgeGameApplet: React.FC<CartridgeGameProps> = ({
  screen,
  userData,
  depth3D = 0.4,
  language,
  onSaveHighScore,
  onExit,
}) => {
  const [, setTick] = useState(0);
  const t = getTranslations(language);

  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);

  // Top screen owns reading the real NCCH container (ExeFS .code + RomFS sprites) from NAND
  useEffect(() => {
    if (screen !== 'top') return;
    let cancelled = false;
    sharedCartridgeState = {
      status: 'loading',
      program: null,
      romfsFiles: undefined,
      errorMsg: null,
    };
    emitUpdate();

    void (async () => {
      try {
        const ncch = await nandDriver.readTitleNcchFromNand(STARBURST_TID);
        if (cancelled) return;
        if (!ncch) {
          throw new Error(
            'Missing NCCH file: ctrnand:/title/00040000/00030800/content/00000000.app'
          );
        }
        const program = buildProgramFromNcch(ncch);
        sharedCartridgeState = {
          status: 'ready',
          program,
          romfsFiles: ncch.romfs,
          errorMsg: null,
        };
        emitUpdate();
      } catch (err) {
        if (cancelled) return;
        sharedCartridgeState = {
          status: 'error',
          program: null,
          romfsFiles: undefined,
          errorMsg: err instanceof Error ? err.message : 'Failed reading NCCH from NAND',
        };
        emitUpdate();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [screen]);

  if (sharedCartridgeState.status === 'loading') {
    return (
      <div className="w-full h-full bg-slate-950 text-sky-300 flex flex-col items-center justify-center gap-2 font-mono text-xs select-none">
        <HardDrive className="w-6 h-6 animate-pulse text-sky-400" />
        <span>
          {screen === 'top'
            ? 'Loading NCCH ExeFS & RomFS from NAND...'
            : 'Mounting /title/00040000/00030800/...'}
        </span>
      </div>
    );
  }

  if (sharedCartridgeState.status === 'error' || !sharedCartridgeState.program) {
    if (screen === 'top') {
      return (
        <div className="w-full h-full bg-slate-950 text-rose-100 p-4 flex flex-col justify-between font-mono select-none">
          <div className="flex items-center gap-2 text-rose-400 font-bold text-xs border-b border-rose-900 pb-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>ErrDisp · NCCH / ExeFS Read Fault</span>
          </div>
          <div className="p-2.5 rounded bg-rose-950/60 border border-rose-700/60 text-[10.5px] text-rose-200 break-words">
            {sharedCartridgeState.errorMsg ?? 'Unknown NAND read error'}
          </div>
          <div className="text-[9.5px] text-slate-400">
            Restore 00000000.app via Recovery Manager or Format NAND in System Settings.
          </div>
        </div>
      );
    }
    return (
      <div className="w-full h-full bg-slate-900 text-slate-200 p-4 flex flex-col justify-between font-mono select-none">
        <div className="text-xs text-rose-300 font-semibold">Starburst Pilot 3D failed to boot from NAND.</div>
        <button
          onClick={onExit}
          className="w-full py-2 rounded bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
        >
          {t.returnHome}
        </button>
      </div>
    );
  }

  return (
    <HomebrewRuntime
      screen={screen}
      program={sharedCartridgeState.program}
      romfsFiles={sharedCartridgeState.romfsFiles}
      depth3D={depth3D}
      initialSaveRaw={JSON.stringify({ highScore: userData.cartridgeHighScore })}
      onWriteSave={(_tid, rawJson) => {
        if (!rawJson) return;
        try {
          const parsed = JSON.parse(rawJson) as { highScore?: number };
          if (typeof parsed.highScore === 'number') {
            void onSaveHighScore(parsed.highScore);
          }
        } catch {
          // ignore invalid save JSON
        }
      }}
      onExit={onExit}
    />
  );
};
