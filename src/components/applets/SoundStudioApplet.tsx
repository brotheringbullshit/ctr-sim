import React, { useEffect, useRef, useState } from 'react';
import { SupportedLanguage, UserSaveData } from '../../nand/types';
import { soundEngine } from '../../audio/soundEngine';
import { getTranslations } from '../../i18n/translations';
import { nandDriver } from '../../nand/idbStorage';
import { AlertTriangle, HardDrive } from 'lucide-react';

interface SoundStudioProps {
  screen: 'top' | 'bottom';
  userData: UserSaveData;
  language?: SupportedLanguage;
  onUpdateUserData: (next: UserSaveData) => Promise<void>;
  onExit: () => void;
}

interface SynthNote {
  label: string;
  freq: number;
}

interface SynthBank {
  id: string;
  name: string;
  wave: OscillatorType;
  notes: SynthNote[];
}

interface SharedSoundRomfsState {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  banks: SynthBank[];
  bankIdx: number;
}

const sharedSoundState: SharedSoundRomfsState = {
  status: 'loading',
  error: null,
  banks: [],
  bankIdx: 0,
};

const soundListeners = new Set<() => void>();
function emitSoundState() {
  soundListeners.forEach((fn) => fn());
}

const SOUND_TID = '0004001000021500';

export const SoundStudioApplet: React.FC<SoundStudioProps> = ({
  screen,
  userData,
  language,
  onUpdateUserData,
  onExit,
}) => {
  const [, setTick] = useState(0);
  const [pattern, setPattern] = useState<number[]>(userData.synthPattern);
  const [playing, setPlaying] = useState(false);
  const [activeStep, setActiveStep] = useState(0);
  const patternRef = useRef(pattern);
  const t = getTranslations(language);

  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    soundListeners.add(fn);
    return () => {
      soundListeners.delete(fn);
    };
  }, []);

  useEffect(() => {
    if (screen !== 'top') return;
    let cancelled = false;
    sharedSoundState.status = 'loading';
    sharedSoundState.error = null;
    emitSoundState();

    void (async () => {
      try {
        const romfs = await nandDriver.readTitleRomFsFromNand(SOUND_TID);
        if (cancelled) return;
        if (!romfs || !romfs['synth_bank.json']) {
          throw new Error(
            'Missing RomFS asset: ctrnand:/title/00040010/00021500/content/00000000.app -> synth_bank.json'
          );
        }
        const parsed = JSON.parse(romfs['synth_bank.json']) as { banks?: SynthBank[] };
        if (!parsed.banks || parsed.banks.length === 0) {
          throw new Error('synth_bank.json contains no synthesizer banks');
        }
        sharedSoundState.banks = parsed.banks;
        sharedSoundState.bankIdx = Math.min(sharedSoundState.bankIdx, parsed.banks.length - 1);
        sharedSoundState.status = 'ready';
        emitSoundState();
      } catch (err) {
        if (cancelled) return;
        sharedSoundState.status = 'error';
        sharedSoundState.error = err instanceof Error ? err.message : 'Failed loading Sound RomFS';
        emitSoundState();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [screen]);

  useEffect(() => {
    patternRef.current = pattern;
  }, [pattern]);

  useEffect(() => {
    setPattern(userData.synthPattern);
  }, [userData.synthPattern]);

  const activeBank = sharedSoundState.banks[sharedSoundState.bankIdx];
  const scaleNotes = activeBank?.notes ?? [];
  const activeWave = activeBank?.wave ?? 'triangle';

  useEffect(() => {
    if (!playing || scaleNotes.length === 0) return;
    const timer = window.setInterval(() => {
      setActiveStep((prev) => {
        const curPattern = patternRef.current;
        if (curPattern.length === 0) return 0;
        const next = (prev + 1) % curPattern.length;
        const note = scaleNotes[curPattern[next] % scaleNotes.length];
        if (note) soundEngine.playTone(note.freq, 0.14, activeWave, 0.22);
        return next;
      });
    }, 220);
    return () => window.clearInterval(timer);
  }, [playing, scaleNotes, activeWave]);

  if (sharedSoundState.status === 'loading') {
    return (
      <div className="w-full h-full bg-slate-950 text-rose-300 flex flex-col items-center justify-center gap-2 font-mono text-xs select-none">
        <HardDrive className="w-5 h-5 animate-pulse" />
        <span>Loading synth_bank.json from CTRNAND...</span>
      </div>
    );
  }

  if (sharedSoundState.status === 'error' || !activeBank) {
    if (screen === 'top') {
      return (
        <div className="w-full h-full bg-slate-950 text-rose-100 p-4 flex flex-col justify-between font-mono select-none">
          <div className="flex items-center gap-2 text-rose-400 font-bold text-xs border-b border-rose-900 pb-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>ErrDisp · RomFS Synth Bank Missing</span>
          </div>
          <div className="p-2.5 rounded bg-rose-950/60 border border-rose-700/60 text-[10.5px] text-rose-200 break-words">
            {sharedSoundState.error}
          </div>
          <div className="text-[9.5px] text-slate-400">Title: {SOUND_TID}</div>
        </div>
      );
    }
    return (
      <div className="w-full h-full bg-slate-900 text-slate-200 p-3 flex flex-col justify-between font-mono">
        <div className="text-xs text-rose-300 font-semibold">3DS Sound failed to load RomFS assets.</div>
        <button onClick={onExit} className="w-full py-1.5 rounded bg-slate-800 text-white text-xs font-semibold cursor-pointer">
          {t.returnHome}
        </button>
      </div>
    );
  }

  if (screen === 'top') {
    return (
      <div className="w-full h-full bg-slate-950 text-rose-50 p-3.5 flex flex-col justify-between select-none">
        <div className="flex items-center justify-between border-b border-slate-800 pb-1">
          <div className="text-xs font-bold font-display text-rose-400">{t.soundTitle}</div>
          <div className="text-[10px] font-mono text-slate-300">{activeBank.name}</div>
        </div>

        <div className="flex-1 flex items-end justify-center gap-2 py-3">
          {pattern.map((noteIdx, step) => {
            const safeNoteIdx = noteIdx % scaleNotes.length;
            const heightPct = 20 + ((safeNoteIdx + 1) / scaleNotes.length) * 75;
            const isCurrent = playing && activeStep === step;
            return (
              <div key={step} className="flex-1 h-full flex flex-col justify-end items-center gap-1">
                <div
                  className={`w-full rounded-t transition-all duration-100 ${
                    isCurrent ? 'bg-rose-400' : 'bg-rose-600/60'
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
                <span className="text-[9px] font-mono text-slate-400">{scaleNotes[safeNoteIdx]?.label}</span>
              </div>
            );
          })}
        </div>

        <div className="text-[10px] text-slate-400 font-mono flex justify-between">
          <span>{playing ? `Step #${activeStep + 1}` : 'romfs:/synth_bank.json'}</span>
          <span>/data/&lt;ID0&gt;/</span>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-rose-50 text-slate-900 p-2.5 flex flex-col justify-between select-none">
      <div className="flex items-center gap-1 pb-1.5 shrink-0">
        {sharedSoundState.banks.map((b, idx) => (
          <button
            key={b.id}
            onClick={() => {
              sharedSoundState.bankIdx = idx;
              emitSoundState();
            }}
            className={`flex-1 py-1 px-1.5 rounded text-[9px] font-semibold border cursor-pointer truncate ${
              idx === sharedSoundState.bankIdx
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-white text-slate-700 border-rose-200 hover:bg-rose-100'
            }`}
          >
            {b.name.split(' (')[0]}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {pattern.map((noteIdx, step) => {
          const safeIdx = noteIdx % scaleNotes.length;
          return (
            <button
              key={step}
              onClick={() => {
                const nextIdx = (safeIdx + 1) % scaleNotes.length;
                const next = [...pattern];
                next[step] = nextIdx;
                setPattern(next);
                soundEngine.playTone(scaleNotes[nextIdx].freq, 0.12, activeWave, 0.22);
              }}
              className="py-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-100 flex flex-col items-center cursor-pointer"
            >
              <span className="text-[9px] font-mono text-slate-400">STEP {step + 1}</span>
              <span className="text-xs font-bold text-rose-600">{scaleNotes[safeIdx]?.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-rose-200">
        <div className="flex gap-1.5">
          <button
            onClick={() => setPlaying((p) => !p)}
            className={`px-3 py-1 rounded text-[10px] font-semibold cursor-pointer ${
              playing ? 'bg-amber-600 text-white' : 'bg-rose-600 text-white'
            }`}
          >
            {playing ? t.soundStop : t.soundPlay}
          </button>
          <button
            onClick={() => void onUpdateUserData({ ...userData, synthPattern: pattern })}
            className="px-2.5 py-1 rounded bg-white border border-rose-300 text-rose-700 text-[10px] font-semibold cursor-pointer"
          >
            {t.save}
          </button>
        </div>
        <button
          onClick={onExit}
          className="px-3 py-1 rounded bg-slate-800 text-white text-[10px] font-semibold cursor-pointer"
        >
          {t.back}
        </button>
      </div>
    </div>
  );
};
