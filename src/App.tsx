import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppletId,
  BootPhase,
  BootStage2Header,
  ConsoleThemeId,
  CtrNandArchiveData,
  CtrNandVolumeData,
  HomeFolder,
  LoadedSystemState,
  PartitionId,
  PartitionIntegrity,
  SystemConfig,
  SystemTitleEntry,
  UserSaveData,
} from './nand/types';
import { nandDriver } from './nand/idbStorage';
import { auditAllPartitions, runBootSequence } from './bootloader/engine';
import { soundEngine } from './audio/soundEngine';
import { fcram } from './ram/fcram';
import { ConsoleShell } from './components/ConsoleShell';
import { BootScreenOverlay, PanicInfo } from './components/BootScreenOverlay';
import { TopScreenBanner } from './components/TopScreenBanner';
import { HomeMenuGrid } from './components/HomeMenuGrid';
import { SystemSettingsApplet } from './components/applets/SystemSettingsApplet';
import { GameNotesApplet } from './components/applets/GameNotesApplet';
import { ActivityLogApplet } from './components/applets/ActivityLogApplet';
import { SoundStudioApplet } from './components/applets/SoundStudioApplet';
import { CartridgeGameApplet } from './components/applets/CartridgeGameApplet';
import {
  MiiMakerApplet,
  SimpleInfoApplet,
} from './components/applets/MiscApplets';
import { HomebrewLauncherApplet } from './components/applets/HomebrewLauncherApplet';
import { HomebrewRuntime } from './sdk/HomebrewRuntime';
import {
  base64ToBytes,
  build3dsxBinary,
  GFX_BOTTOM,
  GFX_TOP,
  HID_KEYS,
  parse3dsxBinary,
  Parsed3dsxBinary,
  SmdhMetadata,
} from './sdk/abi3dsx';
import { hidBridge } from './sdk/hidState';
import { SAMPLE_HOMEBREW_APPS } from './sdk/samples';
import {
  installHomebrewPackageToCtrNand,
  uninstallHomebrewPackageFromCtrNand,
} from './nand/payloads';

const THEME_CYCLE: ConsoleThemeId[] = [
  'classic-white',
  'dark-charcoal',
  'cobalt-blue',
  'famicom-red',
  'mint-cream',
];

export default function App() {
  const [phase, setPhase] = useState<BootPhase>('bootrom');
  const [panicInfo, setPanicInfo] = useState<PanicInfo | null>(null);
  const [stage2ConfigHeader, setStage2ConfigHeader] = useState<BootStage2Header | null>(null);
  const [partitionChecks, setPartitionChecks] = useState<Record<PartitionId, PartitionIntegrity> | null>(null);

  const [systemState, setSystemState] = useState<LoadedSystemState | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [openFolderId, setOpenFolderId] = useState<string | null>(null);
  const [activeApplet, setActiveApplet] = useState<AppletId | null>(null);
  const [activeHomebrewTid, setActiveHomebrewTid] = useState<string | null>(null);
  const [activeHomebrewProgram, setActiveHomebrewProgram] = useState<Parsed3dsxBinary | null>(null);
  const [activeHomebrewRomfs, setActiveHomebrewRomfs] = useState<Record<string, string> | undefined>(undefined);
  const [homebrewFault, setHomebrewFault] = useState<string | null>(null);
  const [appletLaunchTime, setAppletLaunchTime] = useState<number | null>(null);

  const [cartridgeInserted] = useState(true);
  const [depth3D, setDepth3D] = useState(0.35);
  const [nandBusy, setNandBusy] = useState(false);
  const [heldBootKey, setHeldBootKey] = useState<'NONE' | 'SELECT' | 'START'>('NONE');

  const abortRef = useRef<AbortController | null>(null);
  const busyTimerRef = useRef<number | null>(null);

  // Expose CTR-SIM Developer SDK globally on window.CTR_SDK
  useEffect(() => {
    const win = window as unknown as Record<string, unknown>;
    win.CTR_SDK = {
      version: '1.0.0',
      HID_KEYS,
      GFX_TOP,
      GFX_BOTTOM,
      compile3dsx: build3dsxBinary,
      parse3dsx: parse3dsxBinary,
      samples: SAMPLE_HOMEBREW_APPS,
    };
    return () => {
      delete win.CTR_SDK;
    };
  }, []);

  // Subscribe to IndexedDB chunk I/O pulses for the physical NAND LED
  useEffect(() => {
    const unsub = nandDriver.subscribeIO(() => {
      setNandBusy(true);
      if (busyTimerRef.current) window.clearTimeout(busyTimerRef.current);
      busyTimerRef.current = window.setTimeout(() => setNandBusy(false), 180);
    });
    return () => {
      unsub();
      if (busyTimerRef.current) window.clearTimeout(busyTimerRef.current);
    };
  }, []);

  const refreshAudit = useCallback(async () => {
    try {
      const checks = await auditAllPartitions();
      setPartitionChecks(checks);
    } catch {
      // Ignore if unprovisioned
    }
  }, []);

  const startBoot = useCallback(
    async (holdKey: 'NONE' | 'SELECT' | 'START' = 'NONE') => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setPanicInfo(null);
      setActiveApplet(null);
      setActiveHomebrewTid(null);
      setActiveHomebrewProgram(null);
      setActiveHomebrewRomfs(undefined);
      setHomebrewFault(null);
      setOpenFolderId(null);
      setSelectedIndex(0);
      setSystemState(null);
      hidBridge.resetAll();

      const res = await runBootSequence(
        {
          onPhaseChange: (p) => setPhase(p),
          onLog: (entry) => {
            const levelStyle =
              entry.level === 'ok'
                ? 'color: #34d399; font-weight: bold;'
                : entry.level === 'warn'
                ? 'color: #fbbf24; font-weight: bold;'
                : entry.level === 'error'
                ? 'color: #f87171; font-weight: bold;'
                : 'color: #38bdf8;';
            console.log(
              `%c[CTR-BOOT +${String(entry.timestampMs).padStart(4, ' ')}ms] %c[${entry.stage}] %c${entry.message}`,
              'color: #64748b; font-family: monospace;',
              levelStyle + ' font-family: monospace;',
              'color: #f1f5f9; font-family: monospace;'
            );
          },
          onPanic: (info) => {
            setPanicInfo(info);
            void refreshAudit();
          },
        },
        { holdKey, abortSignal: ctrl.signal }
      );

      if (res.outcome === 'home_menu') {
        setSystemState(res.state);
        setPartitionChecks(res.state.partitionChecks);
        soundEngine.enabled = res.state.config.soundEnabled;
        soundEngine.playStartupSound();
      } else if (res.outcome === 'stage2_config') {
        setStage2ConfigHeader(res.header);
        setPartitionChecks(res.partitionChecks);
      } else if (res.outcome === 'nand_recovery') {
        setPartitionChecks(res.partitionChecks);
      }
    },
    [refreshAudit]
  );

  // Initial cold boot on mount
  useEffect(() => {
    void startBoot('NONE');
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const titlesByApplet = useMemo(() => {
    const map: Record<string, SystemTitleEntry> = {};
    systemState?.titles.forEach((t) => {
      map[t.appletId] = t;
    });
    return map;
  }, [systemState]);

  const parsedHomebrewByTid = useMemo(() => {
    const map: Record<string, Parsed3dsxBinary> = {};
    const codeMap = systemState?.ctrNand.homebrewCode;
    if (!codeMap) return map;
    for (const [tid, b64] of Object.entries(codeMap)) {
      try {
        map[tid] = parse3dsxBinary(base64ToBytes(b64));
      } catch {
        // Ignore corrupt .3dsx entry
      }
    }
    return map;
  }, [systemState]);

  const homebrewMetaByTid = useMemo(() => {
    const map: Record<string, SmdhMetadata> = {};
    for (const [tid, parsed] of Object.entries(parsedHomebrewByTid)) {
      map[tid] = parsed.smdh;
    }
    return map;
  }, [parsedHomebrewByTid]);

  const handleUpdateConfig = useCallback(async (nextConfig: SystemConfig) => {
    soundEngine.enabled = nextConfig.soundEnabled;
    fcram.writeSystemConfigCache(nextConfig);
    setSystemState((prev) => (prev ? { ...prev, config: nextConfig } : prev));
    await nandDriver.saveSystemConfig(nextConfig);
  }, []);

  const handleUpdateUserData = useCallback(async (nextUser: UserSaveData) => {
    fcram.writeUserDataCache(nextUser);
    setSystemState((prev) => (prev ? { ...prev, userData: nextUser } : prev));
    await nandDriver.saveUserData(nextUser);
  }, []);

  const handleUpdateCtrNand = useCallback(async (nextCtr: CtrNandArchiveData) => {
    fcram.writeCtrNandCache(nextCtr);
    setSystemState((prev) =>
      prev ? { ...prev, ctrNand: nextCtr, titles: nextCtr.titles } : prev
    );
    await nandDriver.saveCtrNandArchive(nextCtr);
  }, []);

  const handleSyncVolume = useCallback((vol: CtrNandVolumeData) => {
    soundEngine.enabled = vol.config.soundEnabled;
    fcram.writeSystemConfigCache(vol.config);
    fcram.writeCtrNandCache(vol.archive);
    fcram.writeUserDataCache(vol.userData);
    setSystemState((prev) =>
      prev
        ? {
            ...prev,
            config: vol.config,
            ctrNand: vol.archive,
            titles: vol.archive.titles,
            userData: vol.userData,
          }
        : prev
    );
  }, []);

  const handleWriteHomebrewSave = useCallback(
    (titleId: string, rawJson: string | null) => {
      const latestUser = fcram.readUserDataCache() ?? systemState?.userData;
      if (!latestUser) return;
      const nextSaves = { ...(latestUser.homebrewSaves ?? {}) };
      if (rawJson === null) {
        delete nextSaves[titleId];
      } else {
        nextSaves[titleId] = rawJson;
      }
      void handleUpdateUserData({
        ...latestUser,
        homebrewSaves: Object.keys(nextSaves).length > 0 ? nextSaves : undefined,
      });
    },
    [systemState, handleUpdateUserData]
  );

  const handleInstallHomebrew = useCallback(
    async (binary3dsx: Uint8Array) => {
      const latestArchive = fcram.readCtrNandCache() ?? systemState?.ctrNand;
      const latestUser = fcram.readUserDataCache() ?? systemState?.userData;
      if (!latestArchive || !latestUser) return;
      const { nextArchive, nextUserData } = installHomebrewPackageToCtrNand(
        latestArchive,
        latestUser,
        binary3dsx
      );
      fcram.writeCtrNandCache(nextArchive);
      fcram.writeUserDataCache(nextUserData);
      setSystemState((prev) =>
        prev ? { ...prev, ctrNand: nextArchive, titles: nextArchive.titles, userData: nextUserData } : prev
      );
      await nandDriver.saveCtrNandArchive(nextArchive);
      await nandDriver.saveUserData(nextUserData);
    },
    [systemState]
  );

  const handleUninstallHomebrew = useCallback(
    async (titleId: string) => {
      const latestArchive = fcram.readCtrNandCache() ?? systemState?.ctrNand;
      const latestUser = fcram.readUserDataCache() ?? systemState?.userData;
      if (!latestArchive || !latestUser) return;
      const { nextArchive, nextUserData } = uninstallHomebrewPackageFromCtrNand(
        latestArchive,
        latestUser,
        titleId
      );
      fcram.writeCtrNandCache(nextArchive);
      fcram.writeUserDataCache(nextUserData);
      setSystemState((prev) =>
        prev ? { ...prev, ctrNand: nextArchive, titles: nextArchive.titles, userData: nextUserData } : prev
      );
      await nandDriver.saveCtrNandArchive(nextArchive);
      await nandDriver.saveUserData(nextUserData);
    },
    [systemState]
  );

  const cartridgeTicketValid = useMemo(() => {
    if (!systemState) return true;
    return systemState.ctrNand.dbs.ticketDb.some(
      (tk) => tk.titleId === '0004000000030800'
    );
  }, [systemState]);

  const cartridgeUpdateVersion = useMemo(() => {
    if (!systemState) return null;
    const updEntry = systemState.ctrNand.dbs.titleDb.find(
      (e) => e.titleId === '0004000E00030800' && e.state === 'Active'
    );
    const updTicket = systemState.ctrNand.dbs.ticketDb.some(
      (tk) => tk.titleId === '0004000E00030800'
    );
    if (!updEntry || !updTicket) return null;
    return updEntry.version;
  }, [systemState]);

  // Play each application's distinct banner jingle when selected on the HOME Menu
  const firstBootDoneRef = useRef(false);
  useEffect(() => {
    if (phase !== 'home_menu' || activeApplet || activeHomebrewTid || !systemState) {
      soundEngine.stopBannerJingle();
      return;
    }
    if (!firstBootDoneRef.current) {
      firstBootDoneRef.current = true;
      return;
    }
    const folder = openFolderId ? systemState.userData.folders[openFolderId] : null;
    const items = folder
      ? folder.items.map((id) => ({ type: 'app' as const, appletId: id }))
      : systemState.userData.slots;
    const item = items[selectedIndex];
    if (item?.type === 'app') {
      if (item.appletId === 'cartridge' && (!cartridgeInserted || !cartridgeTicketValid)) {
        soundEngine.stopBannerJingle();
        return;
      }
      soundEngine.playBannerJingle(item.appletId);
    } else if (item?.type === 'homebrew') {
      soundEngine.playBannerJingle('homebrew-custom');
    } else {
      soundEngine.stopBannerJingle();
    }
  }, [phase, activeApplet, activeHomebrewTid, systemState, openFolderId, selectedIndex, cartridgeInserted, cartridgeTicketValid]);

  const handleLaunchApplet = useCallback(
    async (appletId: AppletId) => {
      if (!systemState) return;
      soundEngine.stopBannerJingle();

      // Verify Title ID registration in title.db, .tmd + NCCH .app files, and .tik license in ticket.db
      const titleEntry = titlesByApplet[appletId];
      if (titleEntry) {
        const launchCheck = fcram.verifyTitleLaunch(titleEntry.titleId);
        if (!launchCheck.ok) {
          soundEngine.playError();
          console.warn(`[HORIZON NS] Launch blocked for ${titleEntry.titleId}: ${launchCheck.reason}`);
          return;
        }
        soundEngine.playConfirm();
      }

      // Allocate simulated APPMEM heap inside 128 MB FCRAM
      fcram.allocateApplet(appletId);
      setActiveHomebrewTid(null);
      setActiveApplet(appletId);
      setAppletLaunchTime(Date.now());

      // Read latest userData from resident FCRAM cache to avoid stale closures
      const currentUserData = fcram.readUserDataCache() ?? systemState.userData;
      const existing = currentUserData.activity[appletId];
      const nextActivity = {
        ...currentUserData.activity,
        [appletId]: {
          appletId,
          launchCount: (existing?.launchCount ?? 0) + 1,
          totalSeconds: existing?.totalSeconds ?? 0,
          lastPlayed: new Date().toISOString().slice(0, 10),
        },
      };
      await handleUpdateUserData({ ...currentUserData, activity: nextActivity });
    },
    [systemState, titlesByApplet, handleUpdateUserData]
  );

  const handleLaunchHomebrew = useCallback(
    async (titleId: string) => {
      if (!systemState) return;
      const launchCheck = fcram.verifyTitleLaunch(titleId);
      if (!launchCheck.ok) {
        soundEngine.playError();
        console.warn(`[HORIZON NS] Launch blocked for ${titleId}: ${launchCheck.reason}`);
        return;
      }

      soundEngine.stopBannerJingle();
      hidBridge.resetAll();
      setActiveApplet(null);
      setActiveHomebrewTid(titleId);
      setActiveHomebrewProgram(null);
      setActiveHomebrewRomfs(undefined);
      setHomebrewFault(null);
      setAppletLaunchTime(Date.now());

      const tid = titleId.toUpperCase();
      const codePath = `/title/${tid.slice(0, 8)}/${tid.slice(8, 16)}/content/code.3dsx`;
      try {
        const rawBytes = await nandDriver.readCtrNandFile(codePath);
        if (!rawBytes) {
          throw new Error(`Missing .3DSX binary on NAND: ctrnand:${codePath}`);
        }
        const prog = parse3dsxBinary(rawBytes);
        const romfs = await nandDriver.readTitleRomFsFromNand(tid).catch(() => null);
        soundEngine.playConfirm();
        fcram.allocateHomebrewProcess(titleId, prog.smdh.shortTitle);
        setActiveHomebrewProgram(prog);
        setActiveHomebrewRomfs(romfs ?? undefined);
      } catch (err) {
        soundEngine.playError();
        setHomebrewFault(err instanceof Error ? err.message : `Failed to load ${codePath}`);
      }
    },
    [systemState]
  );

  const handleExitApplet = useCallback(async () => {
    hidBridge.resetAll();
    if (activeHomebrewTid) {
      soundEngine.playBack();
      fcram.freeApplet(`hb:${activeHomebrewTid}`);
      setActiveHomebrewTid(null);
      setActiveHomebrewProgram(null);
      setActiveHomebrewRomfs(undefined);
      setHomebrewFault(null);
      setAppletLaunchTime(null);
      return;
    }
    if (!activeApplet || !systemState) {
      setActiveApplet(null);
      return;
    }
    soundEngine.playBack();
    const exitingApplet = activeApplet;
    const elapsedSec = appletLaunchTime
      ? Math.max(1, Math.round((Date.now() - appletLaunchTime) / 1000))
      : 1;

    setActiveApplet(null);
    setAppletLaunchTime(null);
    fcram.freeApplet(exitingApplet);

    const currentUserData = fcram.readUserDataCache() ?? systemState.userData;
    const existing = currentUserData.activity[exitingApplet];
    if (existing) {
      const nextActivity = {
        ...currentUserData.activity,
        [exitingApplet]: {
          ...existing,
          totalSeconds: existing.totalSeconds + elapsedSec,
        },
      };
      await handleUpdateUserData({ ...currentUserData, activity: nextActivity });
    }
  }, [activeApplet, activeHomebrewTid, appletLaunchTime, systemState, handleUpdateUserData]);

  const handleRepairPartition = async (id: PartitionId) => {
    await nandDriver.repairPartition(id);
    soundEngine.playConfirm();
    await refreshAudit();
    if (phase === 'panic') {
      void startBoot('NONE');
    }
  };

  const handleReflashAll = async () => {
    abortRef.current?.abort();
    fcram.reset();
    soundEngine.stopBannerJingle();
    setPhase('provisioning');
    setActiveApplet(null);
    await nandDriver.provisionFreshNand();
    await startBoot('NONE');
  };

  // Directional navigation on console D-Pad / Circle Pad / Keyboard
  const handleDirection = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right') => {
      if (activeHomebrewTid || activeApplet === 'homebrew-launcher' || activeApplet === 'cartridge') {
        return;
      }
      if (phase !== 'home_menu' || activeApplet || !systemState) return;

      const folder = openFolderId ? systemState.userData.folders[openFolderId] : null;
      const total = folder ? folder.items.length : systemState.userData.slots.length;
      const rows = systemState.config.gridRows;

      setSelectedIndex((prev) => {
        let next = prev;
        if (dir === 'up') {
          if (prev % rows > 0) next = prev - 1;
        } else if (dir === 'down') {
          if (prev % rows < rows - 1 && prev + 1 < total) next = prev + 1;
        } else if (dir === 'left') {
          if (prev - rows >= 0) next = prev - rows;
        } else if (dir === 'right') {
          if (prev + rows < total) next = prev + rows;
        }
        if (next !== prev) soundEngine.playCursorTick();
        return next;
      });
    },
    [activeApplet, activeHomebrewTid, phase, systemState, openFolderId]
  );

  const handleHoldDirection = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right', pressed: boolean) => {
      const bit =
        dir === 'up'
          ? HID_KEYS.KEY_DUP
          : dir === 'down'
          ? HID_KEYS.KEY_DDOWN
          : dir === 'left'
          ? HID_KEYS.KEY_DLEFT
          : HID_KEYS.KEY_DRIGHT;
      hidBridge.setKey(bit, pressed);
    },
    []
  );

  const handleHoldButton = useCallback(
    (btn: 'A' | 'B' | 'X' | 'Y' | 'L' | 'R' | 'SELECT' | 'START', pressed: boolean) => {
      const map: Record<typeof btn, number> = {
        A: HID_KEYS.KEY_A,
        B: HID_KEYS.KEY_B,
        X: HID_KEYS.KEY_X,
        Y: HID_KEYS.KEY_Y,
        L: HID_KEYS.KEY_L,
        R: HID_KEYS.KEY_R,
        SELECT: HID_KEYS.KEY_SELECT,
        START: HID_KEYS.KEY_START,
      };
      hidBridge.setKey(map[btn], pressed);
    },
    []
  );

  const handleConsoleButton = useCallback(
    (btn: 'A' | 'B' | 'X' | 'Y' | 'SELECT' | 'START' | 'HOME' | 'POWER') => {
      if (btn === 'POWER') {
        hidBridge.resetAll();
        if (phase === 'off') {
          const override = heldBootKey;
          setHeldBootKey('NONE');
          void startBoot(override);
        } else {
          abortRef.current?.abort();
          soundEngine.stopBannerJingle();
          fcram.reset();
          setPhase('off');
          setActiveApplet(null);
          setActiveHomebrewTid(null);
          setActiveHomebrewProgram(null);
          setActiveHomebrewRomfs(undefined);
          setHomebrewFault(null);
        }
        return;
      }

      if (phase === 'off' && (btn === 'START' || btn === 'SELECT')) {
        setHeldBootKey((prev) => (prev === btn ? 'NONE' : btn));
        return;
      }

      if (btn === 'HOME') {
        if (activeApplet || activeHomebrewTid) {
          void handleExitApplet();
        } else if (openFolderId) {
          soundEngine.playBack();
          setOpenFolderId(null);
          setSelectedIndex(0);
        }
        return;
      }

      if (activeHomebrewTid || activeApplet === 'homebrew-launcher' || activeApplet === 'cartridge') {
        return;
      }

      if (phase === 'stage2_config' && btn === 'START') {
        void startBoot('NONE');
        return;
      }

      if (phase !== 'home_menu' || !systemState) return;

      if (btn === 'B' && openFolderId && !activeApplet) {
        soundEngine.playBack();
        setOpenFolderId(null);
        setSelectedIndex(0);
        return;
      }

      if (btn === 'A' && !activeApplet) {
        const folder = openFolderId ? systemState.userData.folders[openFolderId] : null;
        const items = folder
          ? folder.items.map((id) => ({ type: 'app' as const, appletId: id }))
          : systemState.userData.slots;
        const item = items[selectedIndex];
        if (!item) return;
        if (item.type === 'app') {
          if (item.appletId === 'cartridge' && (!cartridgeInserted || !cartridgeTicketValid)) {
            soundEngine.playError();
            return;
          }
          void handleLaunchApplet(item.appletId);
        } else if (item.type === 'homebrew') {
          void handleLaunchHomebrew(item.titleId);
        } else if (item.type === 'folder') {
          soundEngine.playConfirm();
          setOpenFolderId(item.folderId);
          setSelectedIndex(0);
        }
      }
    },
    [
      phase,
      activeApplet,
      activeHomebrewTid,
      openFolderId,
      systemState,
      selectedIndex,
      cartridgeInserted,
      cartridgeTicketValid,
      heldBootKey,
      startBoot,
      handleExitApplet,
      handleLaunchApplet,
      handleLaunchHomebrew,
    ]
  );

  // Global keyboard bindings for desktop control + live 60fps HID input mask
  useEffect(() => {
    const mapKeyToHid = (k: string): number => {
      switch (k) {
        case 'ArrowLeft':
        case 'a':
        case 'A':
          return HID_KEYS.KEY_DLEFT;
        case 'ArrowRight':
        case 'd':
        case 'D':
          return HID_KEYS.KEY_DRIGHT;
        case 'ArrowUp':
        case 'w':
        case 'W':
          return HID_KEYS.KEY_DUP;
        case 'ArrowDown':
        case 's':
        case 'S':
          return HID_KEYS.KEY_DDOWN;
        case 'z':
        case 'Z':
        case 'Enter':
        case ' ':
          return HID_KEYS.KEY_A;
        case 'x':
        case 'X':
        case 'Escape':
        case 'Backspace':
          return HID_KEYS.KEY_B;
        case 'c':
        case 'C':
        case 'i':
        case 'I':
          return HID_KEYS.KEY_X;
        case 'v':
        case 'V':
        case 'k':
        case 'K':
          return HID_KEYS.KEY_Y;
        case 'q':
        case 'Q':
          return HID_KEYS.KEY_L;
        case 'e':
        case 'E':
          return HID_KEYS.KEY_R;
        case 'Shift':
          return HID_KEYS.KEY_SELECT;
        case 'p':
        case 'P':
          return HID_KEYS.KEY_START;
        default:
          return 0;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const bit = mapKeyToHid(e.key);
      if (bit) {
        hidBridge.setKey(bit, true);
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleDirection('left');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleDirection('right');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleDirection('up');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleDirection('down');
      } else if (e.key === 'Enter' || (e.key === ' ' && activeApplet === 'cartridge')) {
        e.preventDefault();
        handleConsoleButton('A');
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        handleConsoleButton('B');
      } else if (e.key.toLowerCase() === 'h' && !e.repeat) {
        handleConsoleButton('HOME');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const bit = mapKeyToHid(e.key);
      if (bit) {
        hidBridge.setKey(bit, false);
      }
    };

    const onBlur = () => hidBridge.resetAll();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [activeApplet, handleDirection, handleConsoleButton]);

  // Render Top & Bottom screen contents based on BootPhase & Active Applet
  const renderScreen = (screen: 'top' | 'bottom') => {
    if (phase !== 'home_menu' || !systemState) {
      return (
        <BootScreenOverlay
          screen={screen}
          phase={phase}
          panicInfo={panicInfo}
          stage2ConfigHeader={stage2ConfigHeader}
          partitionChecks={partitionChecks}
          onRepairPartition={(id) => void handleRepairPartition(id)}
          onRefreshAudit={refreshAudit}
          onReboot={(hold) => void startBoot(hold)}
        />
      );
    }

    if (activeApplet) {
      switch (activeApplet) {
        case 'system-settings':
          return (
            <SystemSettingsApplet
              screen={screen}
              config={systemState.config}
              ctrNand={systemState.ctrNand}
              onUpdateConfig={handleUpdateConfig}
              onUpdateCtrNand={handleUpdateCtrNand}
              onSyncVolume={handleSyncVolume}
              onFormatNand={() => void handleReflashAll()}
              onExit={() => void handleExitApplet()}
            />
          );
        case 'game-notes':
          return (
            <GameNotesApplet
              screen={screen}
              userData={systemState.userData}
              language={systemState.config.language}
              onUpdateUserData={handleUpdateUserData}
              onExit={() => void handleExitApplet()}
            />
          );
        case 'activity-log':
          return (
            <ActivityLogApplet
              screen={screen}
              config={systemState.config}
              userData={systemState.userData}
              titlesByApplet={titlesByApplet}
              onEarnSteps={async (steps, coins) => {
                soundEngine.playConfirm();
                const latestCfg = fcram.readSystemConfigCache() ?? systemState.config;
                await handleUpdateConfig({
                  ...latestCfg,
                  totalSteps: latestCfg.totalSteps + steps,
                  playCoins: Math.min(300, latestCfg.playCoins + coins),
                });
              }}
              onExit={() => void handleExitApplet()}
            />
          );
        case 'sound-studio':
          return (
            <SoundStudioApplet
              screen={screen}
              userData={systemState.userData}
              language={systemState.config.language}
              onUpdateUserData={handleUpdateUserData}
              onExit={() => void handleExitApplet()}
            />
          );
        case 'cartridge':
          return (
            <CartridgeGameApplet
              screen={screen}
              userData={systemState.userData}
              depth3D={depth3D}
              language={systemState.config.language}
              onSaveHighScore={async (score) => {
                const latestUser = fcram.readUserDataCache() ?? systemState.userData;
                await handleUpdateUserData({
                  ...latestUser,
                  cartridgeHighScore: Math.max(latestUser.cartridgeHighScore, score),
                });
              }}
              onExit={() => void handleExitApplet()}
            />
          );
        case 'mii-maker':
          return (
            <MiiMakerApplet
              screen={screen}
              userData={systemState.userData}
              language={systemState.config.language}
              onUpdateUserData={handleUpdateUserData}
              onExit={() => void handleExitApplet()}
            />
          );
        case 'health-safety':
        case 'camera-ar':
        case 'browser':
          return (
            <SimpleInfoApplet
              kind={activeApplet}
              screen={screen}
              depth3D={depth3D}
              language={systemState.config.language}
              onExit={() => void handleExitApplet()}
            />
          );
        case 'homebrew-launcher':
          return (
            <HomebrewLauncherApplet
              screen={screen}
              ctrNand={systemState.ctrNand}
              userData={systemState.userData}
              depth3D={depth3D}
              onInstallHomebrew={handleInstallHomebrew}
              onUninstallHomebrew={handleUninstallHomebrew}
              onWriteSave={handleWriteHomebrewSave}
              onLaunchInstalled={(tid) => void handleLaunchHomebrew(tid)}
              onExit={() => void handleExitApplet()}
            />
          );
      }
    }

    if (activeHomebrewTid) {
      if (homebrewFault) {
        if (screen === 'top') {
          return (
            <div className="w-full h-full bg-slate-950 text-rose-100 p-4 flex flex-col justify-between font-mono select-none">
              <div className="text-rose-400 font-bold text-xs border-b border-rose-900 pb-2">
                ErrDisp · 3DSX Binary Load Fault
              </div>
              <div className="p-2.5 rounded bg-rose-950/60 border border-rose-700/60 text-[10.5px] text-rose-200 break-words">
                {homebrewFault}
              </div>
              <div className="text-[9.5px] text-slate-400">
                Reinstall the .3dsx package via Homebrew Launcher or Format NAND.
              </div>
            </div>
          );
        }
        return (
          <div className="w-full h-full bg-slate-900 text-slate-200 p-4 flex flex-col justify-between font-mono select-none">
            <div className="text-xs text-rose-300 font-semibold">
              Failed to execute {activeHomebrewTid} from CTRNAND FAT16.
            </div>
            <button
              onClick={() => void handleExitApplet()}
              className="w-full py-2 rounded bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold cursor-pointer"
            >
              Return to HOME Menu
            </button>
          </div>
        );
      }
      if (!activeHomebrewProgram) {
        return (
          <div className="w-full h-full bg-slate-950 text-sky-300 flex items-center justify-center font-mono text-xs select-none">
            Reading .3DSX from CTRNAND FAT16...
          </div>
        );
      }
      return (
        <HomebrewRuntime
          screen={screen}
          program={activeHomebrewProgram}
          romfsFiles={activeHomebrewRomfs}
          depth3D={depth3D}
          initialSaveRaw={systemState.userData.homebrewSaves?.[activeHomebrewTid]}
          onWriteSave={handleWriteHomebrewSave}
          onExit={() => void handleExitApplet()}
        />
      );
    }

    const activeFolder = openFolderId ? systemState.userData.folders[openFolderId] ?? null : null;
    const displayedItems = activeFolder
      ? activeFolder.items.map((id) => ({ type: 'app' as const, appletId: id }))
      : systemState.userData.slots;
    const selectedItem = displayedItems[selectedIndex] ?? null;

    if (screen === 'top') {
      return (
        <TopScreenBanner
          config={systemState.config}
          selectedItem={selectedItem}
          openFolder={activeFolder}
          titlesByApplet={titlesByApplet}
          homebrewMetaByTid={homebrewMetaByTid}
          folders={systemState.userData.folders}
          cartridgeInserted={cartridgeInserted}
          cartridgeTicketValid={cartridgeTicketValid}
          cartridgeUpdateVersion={cartridgeUpdateVersion}
          depth3D={depth3D}
          suspendedApplet={activeApplet ?? (activeHomebrewTid ? 'homebrew' : null)}
        />
      );
    }

    return (
      <HomeMenuGrid
        config={systemState.config}
        userData={systemState.userData}
        titlesByApplet={titlesByApplet}
        homebrewMetaByTid={homebrewMetaByTid}
        selectedIndex={selectedIndex}
        openFolderId={openFolderId}
        cartridgeInserted={cartridgeInserted}
        cartridgeTicketValid={cartridgeTicketValid}
        cartridgeUpdateVersion={cartridgeUpdateVersion}
        onSelectIndex={(idx) => {
          soundEngine.playCursorTick();
          setSelectedIndex(idx);
        }}
        onLaunchApplet={(id) => void handleLaunchApplet(id)}
        onLaunchHomebrew={(tid) => void handleLaunchHomebrew(tid)}
        onUninstallHomebrew={(tid) => void handleUninstallHomebrew(tid)}
        onOpenFolder={(fid) => {
          soundEngine.playConfirm();
          setOpenFolderId(fid);
        }}
        onChangeGridRows={(rows) => {
          soundEngine.playCursorTick();
          const latestCfg = fcram.readSystemConfigCache() ?? systemState.config;
          void handleUpdateConfig({ ...latestCfg, gridRows: rows });
        }}
        onCycleBrightness={() => {
          soundEngine.playCursorTick();
          const latestCfg = fcram.readSystemConfigCache() ?? systemState.config;
          const next = ((latestCfg.brightness % 5) + 1) as 1 | 2 | 3 | 4 | 5;
          void handleUpdateConfig({ ...latestCfg, brightness: next });
        }}
        onCycleTheme={() => {
          soundEngine.playConfirm();
          const latestCfg = fcram.readSystemConfigCache() ?? systemState.config;
          const idx = THEME_CYCLE.indexOf(latestCfg.themeId);
          const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
          void handleUpdateConfig({ ...latestCfg, themeId: next });
        }}
        onMoveOrCreateFolder={(action) => {
          const latestUser = fcram.readUserDataCache() ?? systemState.userData;
          if (action.type === 'swap') {
            const slots = [...latestUser.slots];
            const tmp = slots[action.from];
            slots[action.from] = slots[action.to];
            slots[action.to] = tmp;
            soundEngine.playConfirm();
            void handleUpdateUserData({ ...latestUser, slots });
          } else {
            const folderId = `fld-${Date.now()}`;
            const slots = [...latestUser.slots];
            slots[action.slotIndex] = { type: 'folder', folderId };
            const folders: Record<string, HomeFolder> = {
              ...latestUser.folders,
              [folderId]: {
                id: folderId,
                name: 'New Folder',
                badgeChar: 'N',
                color: '#0d9488',
                items: ['health-safety'],
              },
            };
            soundEngine.playConfirm();
            void handleUpdateUserData({ ...latestUser, slots, folders });
          }
        }}
      />
    );
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex items-center justify-center p-4 sm:p-6">
      <main className="w-full flex items-center justify-center">
        <ConsoleShell
          topScreen={renderScreen('top')}
          bottomScreen={renderScreen('bottom')}
          poweredOn={phase !== 'off'}
          nandBusy={nandBusy}
          wirelessOn={phase === 'home_menu' ? (systemState?.config.wirelessEnabled ?? true) : false}
          brightness={systemState?.config.brightness ?? 4}
          depth3D={depth3D}
          heldBootKey={heldBootKey}
          onChangeDepth3D={setDepth3D}
          onPressDirection={handleDirection}
          onPressButton={handleConsoleButton}
          onHoldDirection={handleHoldDirection}
          onHoldButton={handleHoldButton}
        />
      </main>
    </div>
  );
}
