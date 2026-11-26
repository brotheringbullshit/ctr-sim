import { SmdhMetadata } from './abi3dsx';

export interface SampleHomebrewApp {
  id: string;
  smdh: SmdhMetadata;
  description: string;
  code: string;
}

export const SAMPLE_HOMEBREW_APPS: SampleHomebrewApp[] = [
  {
    id: 'hyper-tunnel-3d',
    description: 'Stereoscopic 3D depth tunnel with D-Pad steering, plasma laser, and FAT16 high score saves.',
    smdh: {
      shortTitle: 'Voxel Tunnel 3D',
      longTitle: 'Voxel Tunnel 3D (libctr Sample)',
      publisher: 'CTR SDK Team',
      titleId: '00040000000F2001',
      productCode: 'CTR-H-VT3D',
      version: 'v1.0.0',
      accentColor: '#0284c7',
      saveSupported: true,
    },
    code: `// Voxel Tunnel 3D — Uses libctr C2D, 3D Parallax Slider, HID, NDSP & CTRNAND Save
const state = {
  x: 0,
  y: 0,
  speed: 1.8,
  score: 0,
  best: 0,
  rings: [],
  pulseTimer: 0,
  hitFlash: 0,
};

function init(ctr) {
  gfxInitDefault();
  gfxSet3D(true);
  svcAllocHeap('VoxelRingBuf', 256 * 1024);
  const saved = fsSaveRead({ best: 0 });
  state.best = saved.best || 0;
  for (let i = 0; i < 8; i++) {
    state.rings.push({
      z: (i + 1) * 0.14,
      gx: (Math.sin(i * 2.1) * 0.55),
      gy: (Math.cos(i * 1.7) * 0.45),
    });
  }
}

function update(ctr, dt) {
  hidScanInput();
  const held = hidKeysHeld();
  const down = hidKeysDown();

  const move = dt * 1.65;
  if (held & KEY_DLEFT) state.x -= move;
  if (held & KEY_DRIGHT) state.x += move;
  if (held & KEY_DUP) state.y -= move;
  if (held & KEY_DDOWN) state.y += move;

  // Touch drag steering on bottom screen
  const touch = hidTouchRead();
  if (touch.touched) {
    state.x += (((touch.px - 160) / 160) - state.x) * Math.min(1, dt * 8);
    state.y += (((touch.py - 120) / 120) - state.y) * Math.min(1, dt * 8);
  }

  state.x = Math.max(-0.85, Math.min(0.85, state.x));
  state.y = Math.max(-0.75, Math.min(0.75, state.y));

  if ((down & KEY_A) || (down & KEY_R)) {
    state.pulseTimer = 0.18;
    ndspPlaySFX('laser');
  }
  if (state.pulseTimer > 0) state.pulseTimer = Math.max(0, state.pulseTimer - dt);
  if (state.hitFlash > 0) state.hitFlash = Math.max(0, state.hitFlash - dt);

  for (const r of state.rings) {
    r.z -= dt * (0.45 + Math.min(0.45, state.score * 0.008));
    if (r.z <= 0.06) {
      const dist = Math.hypot(state.x - r.gx, state.y - r.gy);
      if (dist < 0.42) {
        state.score += 10;
        ndspPlaySFX('coin');
        if (state.score > state.best) {
          state.best = state.score;
          fsSaveWrite({ best: state.best });
        }
      } else {
        state.score = Math.max(0, state.score - 5);
        state.hitFlash = 0.25;
        ndspPlaySFX('hit');
      }
      r.z = 1.15;
      r.gx = (Math.random() - 0.5) * 1.25;
      r.gy = (Math.random() - 0.5) * 0.95;
    }
  }
}

function drawTop(c2d) {
  c2d.clear(GFX_TOP, state.hitFlash > 0 ? '#3b0712' : '#020617');
  const sorted = [...state.rings].sort((a, b) => b.z - a.z);

  for (const r of sorted) {
    const scale = 1 / (r.z + 0.12);
    const sx = 200 + (r.gx - state.x) * 90 * scale;
    const sy = 120 + (r.gy - state.y) * 70 * scale;
    const rad = Math.max(6, 26 * scale);
    const zParallax = (0.6 - r.z) * 2.2;
    c2d.drawStrokeRect(GFX_TOP, sx - rad, sy - rad * 0.72, rad * 2, rad * 1.44, '#38bdf8', 2, zParallax);
  }

  // Player ship reticle in foreground depth layer (+1.8)
  const px = 200 + state.x * 95;
  const py = 120 + state.y * 65;
  c2d.drawTriangle(GFX_TOP, px, py - 11, px - 14, py + 10, px + 14, py + 10, '#f8fafc', 1.8);
  if (state.pulseTimer > 0) {
    c2d.drawCircle(GFX_TOP, px, py - 14, 7, '#34d399', 2.2);
  }

  c2d.drawText(GFX_TOP, 10, 8, 'SCORE ' + state.score, '#f8fafc', 12, 'left', 1.4);
  c2d.drawText(GFX_TOP, 390, 8, 'BEST ' + state.best, '#38bdf8', 12, 'right', 1.4);
}

function drawBottom(c2d) {
  c2d.clear(GFX_BOTTOM, '#0f172a');
  c2d.drawText(GFX_BOTTOM, 160, 12, 'VOXEL TUNNEL 3D · TOUCH PAD', '#38bdf8', 11, 'center');
  c2d.drawStrokeRect(GFX_BOTTOM, 24, 38, 272, 160, '#334155', 2);

  // Touch target crosshair
  const tx = 160 + state.x * 115;
  const ty = 118 + state.y * 65;
  c2d.drawLine(GFX_BOTTOM, tx, 42, tx, 194, '#1e293b', 1);
  c2d.drawLine(GFX_BOTTOM, 28, ty, 292, ty, '#1e293b', 1);
  c2d.drawCircle(GFX_BOTTOM, tx, ty, 12, '#0284c7');
  c2d.drawCircle(GFX_BOTTOM, tx, ty, 5, '#e0f2fe');

  const depth = Math.round(osGet3DSliderState() * 100);
  c2d.drawText(GFX_BOTTOM, 24, 212, '3D DEPTH: ' + depth + '%', '#94a3b8', 10);
  c2d.drawText(GFX_BOTTOM, 296, 212, 'D-PAD / STYLUS', '#94a3b8', 10, 'right');
}
`,
  },
  {
    id: 'touch-breakout',
    description: 'Dual-screen brick breaker controlled via Bottom Touch LCD or D-Pad.',
    smdh: {
      shortTitle: 'Touch Breakout',
      longTitle: 'Touch Breakout 3D',
      publisher: 'CTR SDK Team',
      titleId: '00040000000F2002',
      productCode: 'CTR-H-BRK2',
      version: 'v1.0.0',
      accentColor: '#10b981',
      saveSupported: true,
    },
    code: `// Touch Breakout — Bottom Touch Paddle + Top 3D Brick Stage
const g = {
  paddleX: 160,
  bx: 200,
  by: 170,
  vx: 145,
  vy: -165,
  score: 0,
  high: 0,
  bricks: [],
};

function spawnBricks() {
  g.bricks = [];
  const colors = ['#f43f5e', '#f59e0b', '#10b981', '#0ea5e9'];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 8; col++) {
      g.bricks.push({ x: 24 + col * 45, y: 34 + row * 18, w: 40, h: 12, color: colors[row], alive: true });
    }
  }
}

function init() {
  gfxInitDefault();
  g.high = fsSaveRead({ high: 0 }).high || 0;
  spawnBricks();
}

function update(ctr, dt) {
  hidScanInput();
  const held = hidKeysHeld();
  if (held & KEY_DLEFT) g.paddleX -= 260 * dt;
  if (held & KEY_DRIGHT) g.paddleX += 260 * dt;

  const touch = hidTouchRead();
  if (touch.touched) {
    g.paddleX = (touch.px / 320) * 400;
  }
  g.paddleX = Math.max(38, Math.min(362, g.paddleX));

  g.bx += g.vx * dt;
  g.by += g.vy * dt;

  if (g.bx < 8) { g.bx = 8; g.vx = Math.abs(g.vx); ndspPlayTone(440, 25); }
  if (g.bx > 392) { g.bx = 392; g.vx = -Math.abs(g.vx); ndspPlayTone(440, 25); }
  if (g.by < 8) { g.by = 8; g.vy = Math.abs(g.vy); ndspPlayTone(520, 25); }

  // Paddle bounce
  if (g.vy > 0 && g.by >= 210 && g.by <= 222 && Math.abs(g.bx - g.paddleX) <= 40) {
    g.vy = -Math.abs(g.vy) * 1.015;
    g.vx = (g.bx - g.paddleX) * 5.2;
    ndspPlaySFX('jump');
  }

  // Bricks
  for (const b of g.bricks) {
    if (!b.alive) continue;
    if (g.bx >= b.x - 5 && g.bx <= b.x + b.w + 5 && g.by >= b.y - 5 && g.by <= b.y + b.h + 5) {
      b.alive = false;
      g.vy = -g.vy;
      g.score += 25;
      ndspPlaySFX('coin');
      if (g.score > g.high) {
        g.high = g.score;
        fsSaveWrite({ high: g.high });
      }
      break;
    }
  }

  if (g.bricks.every((b) => !b.alive)) {
    spawnBricks();
  }

  if (g.by > 246) {
    g.score = 0;
    g.bx = 200;
    g.by = 170;
    g.vx = 140;
    g.vy = -160;
    ndspPlaySFX('error');
    spawnBricks();
  }
}

function drawTop(c2d) {
  c2d.clear(GFX_TOP, '#030712');
  for (const b of g.bricks) {
    if (!b.alive) continue;
    c2d.drawRect(GFX_TOP, b.x, b.y, b.w, b.h, b.color, 0.8);
  }
  c2d.drawRect(GFX_TOP, g.paddleX - 36, 214, 72, 9, '#34d399', 1.6);
  c2d.drawCircle(GFX_TOP, g.bx, g.by, 6, '#f8fafc', 1.9);
  c2d.drawText(GFX_TOP, 10, 8, 'SCORE ' + g.score, '#f8fafc', 11, 'left', 1.5);
  c2d.drawText(GFX_TOP, 390, 8, 'HIGH ' + g.high, '#34d399', 11, 'right', 1.5);
}

function drawBottom(c2d) {
  c2d.clear(GFX_BOTTOM, '#064e3b');
  c2d.drawRect(GFX_BOTTOM, 16, 20, 288, 180, '#022c22');
  const px = (g.paddleX / 400) * 320;
  c2d.drawRect(GFX_BOTTOM, px - 34, 112, 68, 20, '#34d399');
  c2d.drawText(GFX_BOTTOM, 160, 52, 'SLIDE STYLUS HERE', '#a7f3d0', 12, 'center');
  c2d.drawText(GFX_BOTTOM, 160, 214, 'STYLUS OR D-PAD TO MOVE', '#6ee7b7', 10, 'center');
}
`,
  },
  {
    id: 'api-playground',
    description: 'Hardware ABI & HID input tester verifying buttons, Touch LCD, 3D slider & CTRNAND save.',
    smdh: {
      shortTitle: 'Hello ABI Test',
      longTitle: 'CTR-SIM API & HID Test Suite',
      publisher: 'CTR SDK Team',
      titleId: '00040000000F2003',
      productCode: 'CTR-H-TEST',
      version: 'v1.0.0',
      accentColor: '#8b5cf6',
      saveSupported: true,
    },
    code: `// CTR-SIM API / ABI Diagnostic & Input Playground
const ctx = {
  boots: 0,
  trail: [],
  angle: 0,
};

function init() {
  gfxInitDefault();
  const prev = fsSaveRead({ boots: 0 });
  ctx.boots = (prev.boots || 0) + 1;
  fsSaveWrite({ boots: ctx.boots });
}

function update(ctr, dt) {
  ctx.angle += dt * 1.8;
  hidScanInput();
  const down = hidKeysDown();
  if (down & KEY_A) ndspPlaySFX('confirm');
  if (down & KEY_B) ndspPlayTone(392, 70);
  if (down & KEY_X) ndspPlayTone(523.25, 70);
  if (down & KEY_Y) ndspPlayTone(659.25, 70);

  const touch = hidTouchRead();
  if (touch.touched) {
    ctx.trail.push({ x: touch.px, y: touch.py, life: 1.0 });
    if (ctx.trail.length > 48) ctx.trail.shift();
  }
  ctx.trail.forEach((p) => (p.life -= dt * 1.4));
  ctx.trail = ctx.trail.filter((p) => p.life > 0);
}

function drawTop(c2d) {
  c2d.clear(GFX_TOP, '#0f0720');
  c2d.drawText(GFX_TOP, 12, 10, 'LIBCTR ABI DIAGNOSTIC · BOOTS: ' + ctx.boots, '#c4b5fd', 11, 'left', 1.2);

  const held = hidKeysHeld();
  const maskHex = '0x' + held.toString(16).toUpperCase().padStart(8, '0');
  c2d.drawText(GFX_TOP, 12, 30, 'REG_HID_PAD: ' + maskHex, '#38bdf8', 12, 'left', 1.5);

  const btns = [
    ['A', KEY_A], ['B', KEY_B], ['X', KEY_X], ['Y', KEY_Y],
    ['L', KEY_L], ['R', KEY_R], ['UP', KEY_DUP], ['DN', KEY_DDOWN],
    ['LT', KEY_DLEFT], ['RT', KEY_DRIGHT], ['SEL', KEY_SELECT], ['STA', KEY_START],
  ];
  btns.forEach(([label, bit], i) => {
    const col = i % 6;
    const row = Math.floor(i / 6);
    const active = (held & bit) !== 0;
    const x = 14 + col * 62;
    const y = 62 + row * 34;
    c2d.drawRect(GFX_TOP, x, y, 54, 24, active ? '#8b5cf6' : '#1e1b4b', 0.8);
    c2d.drawText(GFX_TOP, x + 27, y + 6, label, active ? '#ffffff' : '#94a3b8', 11, 'center', 1.1);
  });

  // Rotating 3D parallax cube marker
  const cx = 200 + Math.cos(ctx.angle) * 65;
  const cy = 182 + Math.sin(ctx.angle) * 20;
  c2d.drawCircle(GFX_TOP, cx, cy, 18, '#7c3aed', 2.2);
  c2d.drawText(GFX_TOP, cx, cy - 6, '3D', '#ffffff', 12, 'center', 2.6);
}

function drawBottom(c2d) {
  c2d.clear(GFX_BOTTOM, '#111827');
  const touch = hidTouchRead();
  c2d.drawText(GFX_BOTTOM, 160, 10, 'TOUCH SCREEN · X=' + touch.px + ' Y=' + touch.py, '#a78bfa', 11, 'center');

  for (const p of ctx.trail) {
    c2d.drawCircle(GFX_BOTTOM, p.x, p.y, Math.max(2, p.life * 9), '#c084fc');
  }
  c2d.drawText(GFX_BOTTOM, 160, 214, 'PRESS A/B/X/Y/L/R OR TOUCH SCREEN', '#94a3b8', 10, 'center');
}
`,
  },
];
