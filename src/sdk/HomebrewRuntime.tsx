import React, { useEffect, useRef, useState } from 'react';
import { Parsed3dsxBinary } from './abi3dsx';
import { compileHomebrewCode, createLibCtrRuntime, HomebrewProgramHooks, LibCtrRuntime } from './libctr';
import { hidBridge } from './hidState';
import { Square, AlertTriangle } from 'lucide-react';

interface HomebrewRuntimeProps {
  screen: 'top' | 'bottom';
  program: Parsed3dsxBinary;
  romfsFiles?: Record<string, string>;
  depth3D: number;
  initialSaveRaw?: string;
  onWriteSave: (titleId: string, rawJson: string | null) => void;
  onExit: () => void;
  isTestRun?: boolean;
}

class SharedHomebrewSession {
  topCanvas: HTMLCanvasElement | null = null;
  bottomCanvas: HTMLCanvasElement | null = null;
  topCtx: CanvasRenderingContext2D | null = null;
  bottomCtx: CanvasRenderingContext2D | null = null;
  depth3D = 0.35;
  running = false;
  saves: Record<string, string> = {};
  runtime: LibCtrRuntime | null = null;
  hooks: HomebrewProgramHooks | null = null;
  rafId: number | null = null;
  activeProgramKey: string | null = null;
  onWriteSaveCb: ((titleId: string, rawJson: string | null) => void) | null = null;
  onErrorCb: ((msg: string | null) => void) | null = null;
}

const session = new SharedHomebrewSession();

export const HomebrewRuntime: React.FC<HomebrewRuntimeProps> = ({
  screen,
  program,
  romfsFiles,
  depth3D,
  initialSaveRaw,
  onWriteSave,
  onExit,
  isTestRun = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);

  useEffect(() => {
    session.depth3D = depth3D;
  }, [depth3D]);

  useEffect(() => {
    session.onWriteSaveCb = onWriteSave;
  }, [onWriteSave]);

  useEffect(() => {
    if (initialSaveRaw !== undefined) {
      session.saves[program.smdh.titleId] = initialSaveRaw;
    }
  }, [initialSaveRaw, program.smdh.titleId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (screen === 'top') {
      session.topCanvas = canvas;
      session.topCtx = ctx;
      session.onErrorCb = setRuntimeError;
    } else {
      session.bottomCanvas = canvas;
      session.bottomCtx = ctx;
    }

    return () => {
      if (screen === 'top') {
        session.topCanvas = null;
        session.topCtx = null;
        session.onErrorCb = null;
      } else {
        session.bottomCanvas = null;
        session.bottomCtx = null;
        hidBridge.setTouch(0, 0, false);
      }
    };
  }, [screen]);

  // Top screen instance owns the 60fps execution lifecycle so logic never ticks twice
  useEffect(() => {
    if (screen !== 'top') return;

    const progKey = `${program.smdh.titleId}:${program.codeCrc32}:${program.codeSize}`;
    session.activeProgramKey = progKey;
    session.running = true;
    setRuntimeError(null);

    const ctr = createLibCtrRuntime({
      titleId: program.smdh.titleId,
      romfsFiles,
      getTopCtx: () => session.topCtx,
      getBottomCtx: () => session.bottomCtx,
      getDepth3D: () => session.depth3D,
      isRunning: () => session.running && session.activeProgramKey === progKey,
      readSaveRaw: (tid) => session.saves[tid],
      writeSaveRaw: (tid, raw) => {
        if (raw === null) {
          delete session.saves[tid];
        } else {
          session.saves[tid] = raw;
        }
        session.onWriteSaveCb?.(tid, raw);
      },
    });
    session.runtime = ctr;

    try {
      const hooks = compileHomebrewCode(program.code, ctr);
      session.hooks = hooks;
      hooks.init?.(ctr);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Compile / init fault';
      setRuntimeError(msg);
      session.running = false;
      return () => {
        ctr.dispose();
      };
    }

    let lastTime = performance.now();
    const step = (now: number) => {
      if (!session.running || session.activeProgramKey !== progKey) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      try {
        const hooks = session.hooks;
        if (hooks) {
          if (hooks.onFrame) {
            hooks.onFrame(ctr, dt);
          } else {
            hooks.update?.(ctr, dt);
            hooks.drawTop?.(ctr.c2d, ctr.gfx, ctr);
            hooks.drawBottom?.(ctr.c2d, ctr.gfx, ctr);
          }
          ctr.renderConsoleOverlay();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Runtime execution fault';
        session.onErrorCb?.(msg);
        session.running = false;
        return;
      }

      session.rafId = window.requestAnimationFrame(step);
    };

    session.rafId = window.requestAnimationFrame(step);

    return () => {
      session.running = false;
      if (session.rafId !== null) {
        window.cancelAnimationFrame(session.rafId);
        session.rafId = null;
      }
      try {
        session.hooks?.onExit?.(ctr);
      } catch {
        // ignore exit hook exceptions
      }
      ctr.dispose();
      session.hooks = null;
      session.runtime = null;
    };
  }, [screen, program, romfsFiles]);

  const mapPointerToLcd = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 320;
    const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 240;
    return { px, py };
  };

  if (screen === 'top') {
    return (
      <div className="w-full h-full relative bg-slate-950 overflow-hidden select-none">
        <canvas ref={canvasRef} width={400} height={240} className="w-full h-full block" />
        {runtimeError && (
          <div className="absolute inset-0 bg-rose-950/92 text-rose-100 p-4 flex flex-col justify-between font-mono">
            <div>
              <div className="flex items-center gap-2 text-rose-300 font-bold text-sm">
                <AlertTriangle className="w-4 h-4" />
                <span>ARM11 Exception — {program.smdh.shortTitle}</span>
              </div>
              <pre className="mt-2 p-2.5 rounded bg-black/50 border border-rose-500/40 text-[11px] whitespace-pre-wrap break-words text-rose-200 max-h-36 overflow-auto">
                {runtimeError}
              </pre>
            </div>
            <button
              onClick={onExit}
              className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer self-end"
            >
              Return
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="w-full h-full relative bg-slate-950 overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        width={320}
        height={240}
        className="w-full h-full block touch-none cursor-crosshair"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const { px, py } = mapPointerToLcd(e);
          hidBridge.setTouch(px, py, true);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 0 && e.pointerType === 'mouse') return;
          const { px, py } = mapPointerToLcd(e);
          hidBridge.setTouch(px, py, true);
        }}
        onPointerUp={(e) => {
          const { px, py } = mapPointerToLcd(e);
          hidBridge.setTouch(px, py, false);
        }}
        onPointerCancel={() => hidBridge.setTouch(0, 0, false)}
        onPointerLeave={() => hidBridge.setTouch(0, 0, false)}
      />
      {isTestRun && (
        <button
          onClick={onExit}
          title="Stop Test Run & Return to DevKit"
          className="absolute top-1.5 right-1.5 px-2 py-1 rounded bg-slate-900/85 hover:bg-rose-600 border border-slate-600 text-slate-200 hover:text-white text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer shadow"
        >
          <Square className="w-2.5 h-2.5 fill-current" />
          <span>STOP</span>
        </button>
      )}
    </div>
  );
};
