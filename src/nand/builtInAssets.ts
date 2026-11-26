import { CtrSpriteAsset, NcchExeFsPayload } from './ncch';

export interface TitleEmbeddedContent {
  exefs?: NcchExeFsPayload;
  romfs?: Record<string, string>;
}

const makeSprite = (
  palette: Record<string, string>,
  rows: string[]
): string => {
  const sprite: CtrSpriteAsset = {
    magic: 'CTRSPR1',
    width: rows[0]?.length ?? 1,
    height: rows.length,
    palette,
    rows,
  };
  return JSON.stringify(sprite, null, 2);
};

// ==================== BOOT / SHARED FONT ARCHIVE (0004009B00014002) ====================
const BOOT_LOGO_SPR = makeSprite(
  {
    '.': '',
    'W': '#f8fafc',
    'C': '#38bdf8',
    'B': '#0284c7',
    'R': '#f43f5e',
    'D': '#1e293b',
  },
  [
    '.............................',
    '.CCCC.TTTTT.RRR.....SSS.I.M.M',
    'C.......T...R..R...S....I.MM.',
    'C.......T...RRR..R..SS..I.M.M',
    'C.......T...R.R.......S.I.M.M',
    '.CCCC...T...R..R...SSS..I.M.M',
    '.............................',
    '.BBBBBBBBBBBBBBBBBBBBBBBBBBB.',
    '.............................',
  ]
);

const BOOT_BANNER_JSON = JSON.stringify(
  {
    headline: 'HORIZON OS · NATIVE_FIRM',
    subline: 'ARM9 + ARM11 Dual-Core Kernel · CTRNAND FAT16 Mounted',
    accentColor: '#38bdf8',
  },
  null,
  2
);

// ==================== STARBURST PILOT 3D (0004000000030800) ====================
const SHIP_SPR = makeSprite(
  {
    '.': '',
    'C': '#38bdf8',
    'B': '#0284c7',
    'W': '#f8fafc',
    'Y': '#fde047',
    'O': '#f97316',
  },
  [
    '.....W.....',
    '....WCW....',
    '....WCW....',
    '...BCCCB...',
    '..BCCCCCB..',
    '.BWWCCCWWB.',
    'B.BCCCCC.B.',
    'B..BCCC..B.',
    '...O.Y.O...',
    '.....O.....',
  ]
);

const ENEMY_SPR = makeSprite(
  {
    '.': '',
    'R': '#f43f5e',
    'D': '#9f1239',
    'W': '#ffe4e6',
    'Y': '#fbbf24',
  },
  [
    '..RRRRR..',
    '.RDDDDDR.',
    'RDWRRRWDR',
    'RDDDDDDDR',
    '.R.Y.Y.R.',
    'R..RRR..R',
    '.R.....R.',
  ]
);

const STAR_SPR = makeSprite(
  {
    '.': '',
    'Y': '#fde047',
    'W': '#fefce8',
  },
  [
    '..Y..',
    '.YWY.',
    'YWWWY',
    '.YWY.',
    '..Y..',
  ]
);

const STARBURST_CODE = `// Starburst Pilot 3D — Executed directly from NCCH ExeFS (.code) & RomFS on NAND
const g = {
  shipX: 200,
  shipY: 196,
  score: 0,
  highScore: 0,
  gameOver: false,
  bullets: [],
  enemies: [],
  stars: [],
  spawnTimer: 0,
  fireCooldown: 0,
  shipSpr: null,
  enemySpr: null,
  starSpr: null,
  sfx: { laserFreq: 880, hitFreq: 540, scoreFreq: 1046.5 },
  cfg: { title: 'STARBURST PILOT 3D', enemySpawnRate: 1.15, bulletSpeed: 330, baseSpeed: 88 },
  assetCount: 0,
};

function init(ctr) {
  gfxInitDefault();
  gfxSet3D(true);
  svcAllocHeap('StarburstVRAM', 512 * 1024);

  // Load real RomFS sprites & audio/config tables directly from NAND NCCH
  g.shipSpr = romfsReadSprite('ship.spr');
  g.enemySpr = romfsReadSprite('enemy.spr');
  g.starSpr = romfsReadSprite('star.spr');
  g.sfx = romfsReadJson('sfx.json');
  g.cfg = romfsReadJson('config.json');
  g.assetCount = romfsList().length;

  const saved = fsSaveRead({ highScore: 0 });
  g.highScore = saved.highScore || 0;

  for (let i = 0; i < 24; i++) {
    g.stars.push({
      x: (i * 53) % 400,
      y: (i * 37) % 240,
      speed: 22 + (i % 4) * 18,
      z: (i % 3) * 0.45 - 0.5,
    });
  }
}

function resetRun() {
  g.shipX = 200;
  g.score = 0;
  g.gameOver = false;
  g.bullets = [];
  g.enemies = [];
  g.spawnTimer = 0;
}

function update(ctr, dt) {
  hidScanInput();
  const held = hidKeysHeld();
  const down = hidKeysDown();
  const touch = hidTouchRead();

  for (const s of g.stars) {
    s.y += s.speed * dt;
    if (s.y > 244) {
      s.y = -6;
      s.x = Math.random() * 392;
    }
  }

  if (g.gameOver) {
    const restartTap = touch.touched && touch.px >= 80 && touch.px <= 240 && touch.py >= 145 && touch.py <= 190;
    if ((down & KEY_A) || (down & KEY_START) || restartTap) {
      ndspPlaySFX('confirm');
      resetRun();
    }
    return;
  }

  // Movement: D-Pad or Bottom Touch Drag / Buttons
  let moveDir = 0;
  if (held & KEY_DLEFT) moveDir -= 1;
  if (held & KEY_DRIGHT) moveDir += 1;
  if (touch.touched) {
    if (touch.py >= 75 && touch.py <= 165) {
      if (touch.px < 105) moveDir = -1;
      else if (touch.px > 215) moveDir = 1;
    } else if (touch.py < 75) {
      g.shipX += (((touch.px / 320) * 400) - g.shipX) * Math.min(1, dt * 10);
    }
  }
  g.shipX = Math.max(24, Math.min(376, g.shipX + moveDir * 210 * dt));

  if (g.fireCooldown > 0) g.fireCooldown -= dt;
  const fireTap = touch.touched && touch.px >= 110 && touch.px <= 210 && touch.py >= 75 && touch.py <= 165;
  if (((down & KEY_A) || (fireTap && g.fireCooldown <= 0)) && g.fireCooldown <= 0) {
    g.bullets.push({ x: g.shipX, y: g.shipY - 12 });
    g.fireCooldown = 0.16;
    ndspPlayTone(g.sfx.laserFreq || 880, 55, 'square', 0.14);
  }

  g.bullets = g.bullets
    .map((b) => ({ x: b.x, y: b.y - (g.cfg.bulletSpeed || 330) * dt }))
    .filter((b) => b.y > -12);

  g.spawnTimer += dt * (g.cfg.enemySpawnRate || 1.15);
  if (g.spawnTimer >= 0.72) {
    g.spawnTimer = 0;
    g.enemies.push({
      x: 24 + Math.random() * 352,
      y: -16,
      speed: (g.cfg.baseSpeed || 88) + Math.random() * 55,
    });
  }

  const nextEnemies = [];
  for (const e of g.enemies) {
    e.y += e.speed * dt;
    const hitIdx = g.bullets.findIndex((b) => Math.abs(b.x - e.x) < 15 && Math.abs(b.y - e.y) < 14);
    if (hitIdx !== -1) {
      g.bullets.splice(hitIdx, 1);
      g.score += 25;
      ndspPlayTone(g.sfx.hitFreq || 540, 70, 'triangle', 0.16);
      if (g.score > g.highScore) {
        g.highScore = g.score;
        fsSaveWrite({ highScore: g.highScore });
      }
    } else if (e.y > 186 && Math.abs(e.x - g.shipX) < 18) {
      g.gameOver = true;
      ndspPlaySFX('error');
    } else if (e.y < 254) {
      nextEnemies.push(e);
    }
  }
  g.enemies = nextEnemies;
}

function drawTop(c2d) {
  c2d.clear(GFX_TOP, '#020617');
  for (const s of g.stars) {
    c2d.drawSprite(GFX_TOP, g.starSpr, s.x - 2, s.y - 2, 1, s.z);
  }

  for (const b of g.bullets) {
    c2d.drawRect(GFX_TOP, b.x - 2, b.y, 4, 11, '#22d3ee', 1.4);
  }

  for (const e of g.enemies) {
    c2d.drawSprite(GFX_TOP, g.enemySpr, e.x - 9, e.y - 7, 2, 1.0);
  }

  c2d.drawSprite(GFX_TOP, g.shipSpr, g.shipX - 11, g.shipY - 10, 2, 1.8);

  c2d.drawText(GFX_TOP, 10, 7, g.cfg.title || 'STARBURST PILOT 3D', '#38bdf8', 10, 'left', 1.5);
  c2d.drawText(GFX_TOP, 390, 7, 'SCORE ' + g.score + '  BEST ' + g.highScore, '#f8fafc', 10, 'right', 1.5);

  if (g.gameOver) {
    c2d.drawRect(GFX_TOP, 70, 76, 260, 88, 'rgba(2,6,23,0.9)', 2.2);
    c2d.drawStrokeRect(GFX_TOP, 70, 76, 260, 88, '#f43f5e', 2, 2.2);
    c2d.drawText(GFX_TOP, 200, 96, 'GAME OVER', '#fb7185', 18, 'center', 2.4);
    c2d.drawText(GFX_TOP, 200, 126, 'SCORE: ' + g.score + '  [A] RESTART', '#e2e8f0', 11, 'center', 2.4);
  }
}

function drawBottom(c2d) {
  c2d.clear(GFX_BOTTOM, '#0f172a');
  c2d.drawText(GFX_BOTTOM, 14, 10, 'STARBURST 3D · NCCH EXEFS', '#38bdf8', 10);
  c2d.drawText(GFX_BOTTOM, 306, 10, g.assetCount + ' ROMFS', '#34d399', 10, 'right');

  // Mini sprite telemetry badge rendered directly from NAND RomFS
  c2d.drawRect(GFX_BOTTOM, 14, 28, 292, 36, '#1e293b');
  c2d.drawSprite(GFX_BOTTOM, g.shipSpr, 24, 36, 2, 0);
  c2d.drawSprite(GFX_BOTTOM, g.enemySpr, 58, 39, 2, 0);
  c2d.drawText(GFX_BOTTOM, 92, 36, 'Sprites & SFX loaded from', '#cbd5e1', 10);
  c2d.drawText(GFX_BOTTOM, 92, 49, '/title/00040000/00030800/', '#38bdf8', 9);

  if (g.gameOver) {
    c2d.drawRect(GFX_BOTTOM, 80, 145, 160, 44, '#059669');
    c2d.drawText(GFX_BOTTOM, 160, 161, 'TAP OR [A] RETRY', '#ffffff', 11, 'center');
  } else {
    c2d.drawRect(GFX_BOTTOM, 16, 80, 84, 82, '#1e293b');
    c2d.drawStrokeRect(GFX_BOTTOM, 16, 80, 84, 82, '#334155', 1.5);
    c2d.drawText(GFX_BOTTOM, 58, 114, '◀', '#f8fafc', 18, 'center');

    c2d.drawRect(GFX_BOTTOM, 110, 80, 100, 82, '#0284c7');
    c2d.drawText(GFX_BOTTOM, 160, 115, 'SHOOT', '#ffffff', 13, 'center');

    c2d.drawRect(GFX_BOTTOM, 220, 80, 84, 82, '#1e293b');
    c2d.drawStrokeRect(GFX_BOTTOM, 220, 80, 84, 82, '#334155', 1.5);
    c2d.drawText(GFX_BOTTOM, 262, 114, '▶', '#f8fafc', 18, 'center');
  }

  c2d.drawText(GFX_BOTTOM, 16, 214, 'D-PAD + [A] OR TOUCH', '#94a3b8', 10);
  c2d.drawText(GFX_BOTTOM, 304, 214, 'HOME TO EXIT', '#64748b', 10, 'right');
}
`;

// ==================== HEALTH & SAFETY (0004001000021300) ====================
const HEALTH_MANUAL_JSON = JSON.stringify(
  {
    header: 'HEALTH AND SAFETY NOTICE (ROMFS)',
    titleId: '0004001000021300',
    importantNotice:
      'Important: Read this safety booklet stored on CTRNAND before using stereoscopic 3D features.',
    bullets: [
      'Take a 10–15 minute break every hour while viewing stereoscopic 3D content.',
      'Adjust the 3D Depth Slider on the right bezel to a comfortable parallax level.',
      'Inspect /title/00040010/00021300/content/00000000.app inside System Settings -> NAND FS to view or edit this RomFS document.',
    ],
  },
  null,
  2
);

const HEALTH_EMBLEM_SPR = makeSprite(
  {
    '.': '',
    'Y': '#f59e0b',
    'W': '#fffbeb',
    'D': '#78350f',
  },
  [
    '....Y....',
    '...YYY...',
    '..YYDYY..',
    '..YYDYY..',
    '.YYYDYYY.',
    '.YYYYYYY.',
    'YYYYDYYYY',
    'YYYYYYYYY',
  ]
);

// ==================== INTERNET BROWSER (0004003000008C02) ====================
const BROWSER_PAGES_JSON = JSON.stringify(
  {
    defaultUrl: 'ctr://nand.local/boot-architecture',
    pages: [
      {
        url: 'ctr://nand.local/boot-architecture',
        title: 'Horizon OS Dual-ARM Boot Chain',
        body: [
          '1. Boot9 (0xFFFF0000) & Boot11 validate NCSD Sector 0 RSA-2048 and decrypt FIRM0 (or failover FIRM1) via Keyslot 0x06.',
          '2. Kernel9 locks OTP, spawns Process9, and mounts TWLN/TWLP, AGBSAVE, and CTRNAND FAT16 via Keyslot 0x04.',
          '3. Kernel11 starts pm, sm, fs, pxi, NS & ErrDisp before booting HOME Menu (0004003000008F02).',
        ],
      },
      {
        url: 'ctr://nand.local/fat16-ctrnand',
        title: 'CTRNAND FAT16 & NCCH Titles',
        body: [
          'Every title lives under /title/<TID_High>/<TID_Low>/content/ as a .tmd manifest + NCCH .app binary.',
          'Executable titles store runnable code in ExeFS and sprites/data inside RomFS.',
          'HOME Menu verifies active registration in /dbs/title.db plus a valid ticket in /dbs/ticket.db.',
        ],
      },
      {
        url: 'ctr://nand.local/libctr-abi',
        title: 'CTR-SIM .3DSX & libctr SDK',
        body: [
          'Developers can compile .3dsx binaries with SMDH metadata and install them straight into CTRNAND FAT16.',
          'libctr exposes c2d drawing + drawSprite, hidScanInput, ndsp audio, fs CTRNAND saves, and romfs asset readers.',
        ],
      },
    ],
  },
  null,
  2
);

// ==================== 3DS CAMERA (0004001000021400) ====================
const CAMERA_TARGETS_JSON = JSON.stringify(
  {
    modes: [
      { id: 'stereo-grid', label: 'Stereo Depth Calibrator', leftLabel: 'L-EYE', rightLabel: 'R-EYE', accent: '#ec4899' },
      { id: 'ar-card', label: 'AR Question Block Target', leftLabel: '[ ? ] L', rightLabel: '[ ? ] R', accent: '#f59e0b' },
      { id: 'horizon-lens', label: 'Horizon Dual-Lens Test', leftLabel: 'CAM-L', rightLabel: 'CAM-R', accent: '#38bdf8' },
    ],
  },
  null,
  2
);

const CAMERA_RETICLE_SPR = makeSprite(
  {
    '.': '',
    'P': '#f472b6',
    'W': '#fdf2f8',
  },
  [
    'PP....PP',
    'P......P',
    '...WW...',
    '..W..W..',
    '..W..W..',
    '...WW...',
    'P......P',
    'PP....PP',
  ]
);

// ==================== 3DS SOUND (0004001000021500) ====================
const SOUND_BANK_JSON = JSON.stringify(
  {
    banks: [
      {
        id: 'chime',
        name: 'Horizon Chime (Triangle)',
        wave: 'triangle',
        notes: [
          { label: 'C5', freq: 523.25 },
          { label: 'D5', freq: 587.33 },
          { label: 'E5', freq: 659.25 },
          { label: 'F5', freq: 698.46 },
          { label: 'G5', freq: 783.99 },
          { label: 'A5', freq: 880.0 },
          { label: 'B5', freq: 987.77 },
          { label: 'C6', freq: 1046.5 },
        ],
      },
      {
        id: 'chip',
        name: '8-Bit Pulse (Square)',
        wave: 'square',
        notes: [
          { label: 'C4', freq: 261.63 },
          { label: 'Eb4', freq: 311.13 },
          { label: 'F4', freq: 349.23 },
          { label: 'G4', freq: 392.0 },
          { label: 'Bb4', freq: 466.16 },
          { label: 'C5', freq: 523.25 },
          { label: 'Eb5', freq: 622.25 },
          { label: 'G5', freq: 783.99 },
        ],
      },
      {
        id: 'soft',
        name: 'Ambient Pad (Sine)',
        wave: 'sine',
        notes: [
          { label: 'F4', freq: 349.23 },
          { label: 'A4', freq: 440.0 },
          { label: 'C5', freq: 523.25 },
          { label: 'E5', freq: 659.25 },
          { label: 'G5', freq: 783.99 },
          { label: 'A5', freq: 880.0 },
          { label: 'C6', freq: 1046.5 },
          { label: 'E6', freq: 1318.51 },
        ],
      },
    ],
  },
  null,
  2
);

// ==================== HOMEBREW LAUNCHER ARCHIVE (00040000000F1000) ====================
const HOMEBREW_ROMFS_JSON = JSON.stringify(
  {
    abi: '3DSX + SMDH + libctr v1.1',
    features: ['C2D Primitives', 'CTRSPR1 Sprites', 'RomFS Reader', 'HID:USER', 'NDSP Synth', 'CTRNAND Save'],
  },
  null,
  2
);

export const BUILTIN_TITLE_CONTENT: Record<string, TitleEmbeddedContent> = {
  '0004009B00014002': {
    romfs: {
      'boot_logo.spr': BOOT_LOGO_SPR,
      'boot_banner.json': BOOT_BANNER_JSON,
    },
  },
  '0004000000030800': {
    exefs: {
      entryPoint: 'init',
      language: 'libctr-js',
      code: STARBURST_CODE,
    },
    romfs: {
      'ship.spr': SHIP_SPR,
      'enemy.spr': ENEMY_SPR,
      'star.spr': STAR_SPR,
      'sfx.json': JSON.stringify({ laserFreq: 880, hitFreq: 540, scoreFreq: 1046.5 }, null, 2),
      'config.json': JSON.stringify(
        {
          title: 'STARBURST PILOT 3D',
          enemySpawnRate: 1.15,
          bulletSpeed: 330,
          baseSpeed: 88,
        },
        null,
        2
      ),
    },
  },
  '0004001000021300': {
    romfs: {
      'manual.json': HEALTH_MANUAL_JSON,
      'emblem.spr': HEALTH_EMBLEM_SPR,
    },
  },
  '0004003000008C02': {
    romfs: {
      'pages.json': BROWSER_PAGES_JSON,
    },
  },
  '0004001000021400': {
    romfs: {
      'targets.json': CAMERA_TARGETS_JSON,
      'reticle.spr': CAMERA_RETICLE_SPR,
    },
  },
  '0004001000021500': {
    romfs: {
      'synth_bank.json': SOUND_BANK_JSON,
    },
  },
  '00040000000F1000': {
    romfs: {
      'manifest.json': HOMEBREW_ROMFS_JSON,
    },
  },
};
