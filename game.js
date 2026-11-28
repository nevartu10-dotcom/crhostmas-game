/* Joulupukin rekiralli — a pseudo-3D Christmas sleigh racer (PWA). */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d', { alpha: false });
  const params = new URLSearchParams(location.search);
  const AUTOPILOT = params.has('autopilot');
  const FAST = Math.max(1, parseInt(params.get('fast') || '1', 10));

  // ---------- helpers ----------
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeIn = (a, b, p) => a + (b - a) * p * p;
  const easeInOut = (a, b, p) => a + (b - a) * (-Math.cos(p * Math.PI) / 2 + 0.5);
  const rand = (a, b) => a + Math.random() * (b - a);
  let seed = 1;
  const srand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const mix = (c, f, t) =>
    'rgb(' + ((c[0] + (f[0] - c[0]) * t) | 0) + ',' + ((c[1] + (f[1] - c[1]) * t) | 0) + ',' + ((c[2] + (f[2] - c[2]) * t) | 0) + ')';
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  };
  const fmtTime = (s) => {
    const m = Math.floor(s / 60);
    const r = s - m * 60;
    return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1).replace('.', ',');
  };

  // ---------- world constants ----------
  const SEG_LEN = 200;
  const RUMBLE_LEN = 3;
  const ROAD_W = 2000; // half width of the road in world units
  const CAM_DEPTH = 1 / Math.tan((50 * Math.PI) / 180);
  const DRAW_DIST = 170;
  const FOG_DENSITY = 4.2;
  const SLED_W = 1000;
  const DEER_H = 1500;

  // physics (speed in segments / second, lateral in road half-widths)
  const GRAV = 42, DRAG = 0.65;
  const STEER = 3.0, GRIP = 1.6, CENT = 0.28, EDGE = 0.98;
  const MIN_SPEED = 20, MAX_SPEED = 80;

  const COL = {
    fog: [62, 84, 142],
    snowL: [238, 245, 253], snowD: [221, 234, 249],
    roadL: [178, 214, 240], roadD: [165, 204, 234],
    track: [143, 184, 220], shine: [226, 243, 255],
    rumR: [214, 32, 50], rumW: [252, 252, 255],
    black: [30, 30, 40], white: [250, 250, 255],
  };

  // ---------- screen / projection ----------
  let W = 0, H = 0, DPR = 1;
  let horizonY = 0, playerScreenY = 0, S = 1, camH = 1500, playerZ = 1200;

  // ---------- sprites ----------
  function mk(w, h, fn) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    fn(g, w, h);
    return c;
  }
  const sprite = (img, worldH) => ({ img, wh: worldH, ww: (worldH * img.width) / img.height });
  const ell = (g, x, y, rx, ry, rot = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fill(); };
  const circ = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };

  function drawPine(g, w, h, decorated, r) {
    const cx = w / 2;
    g.fillStyle = 'rgba(40,60,110,0.25)';
    ell(g, cx, h - 8, w * 0.36, 8);
    g.fillStyle = '#4a2f1c';
    g.fillRect(cx - w * 0.06, h * 0.84, w * 0.12, h * 0.15);
    const tiers = 4;
    for (let i = 0; i < tiers; i++) {
      const top = h * (0.03 + i * 0.17);
      const bot = h * (0.34 + i * 0.17);
      const half = w * (0.2 + i * 0.095);
      g.fillStyle = i % 2 ? '#1c5a3b' : '#226a43';
      g.beginPath();
      g.moveTo(cx, top);
      g.quadraticCurveTo(cx + half * 0.45, (top + bot) / 2, cx + half, bot);
      g.quadraticCurveTo(cx, bot + h * 0.04, cx - half, bot);
      g.quadraticCurveTo(cx - half * 0.45, (top + bot) / 2, cx, top);
      g.fill();
      g.fillStyle = 'rgba(0,20,10,0.22)';
      g.beginPath();
      g.moveTo(cx, top);
      g.quadraticCurveTo(cx + half * 0.45, (top + bot) / 2, cx + half, bot);
      g.quadraticCurveTo(cx + half * 0.5, bot + h * 0.03, cx + 2, bot + h * 0.035);
      g.fill();
      // snow on the tier
      const sy = top + (bot - top) * 0.55;
      const sx = half * 0.56;
      g.fillStyle = '#f3f8ff';
      g.beginPath();
      g.moveTo(cx, top - 2);
      g.quadraticCurveTo(cx + sx * 0.5, top + (sy - top) * 0.45, cx + sx, sy);
      const bumps = 4;
      for (let k = bumps; k > 0; k--) {
        const x0 = cx - sx + ((2 * sx) * k) / bumps;
        const x1 = cx - sx + ((2 * sx) * (k - 1)) / bumps;
        g.quadraticCurveTo((x0 + x1) / 2, sy + h * 0.035 * (0.6 + r() * 0.6), x1, sy - h * 0.01);
      }
      g.quadraticCurveTo(cx - sx * 0.5, top + (sy - top) * 0.45, cx, top - 2);
      g.fill();
      g.fillStyle = 'rgba(150,180,230,0.35)';
      ell(g, cx + sx * 0.35, sy - h * 0.01, sx * 0.4, h * 0.012);
    }
    if (decorated) {
      const colors = ['#e3263b', '#ffd23f', '#3fa9f5', '#ff7eb6', '#ffffff'];
      for (let i = 0; i < 26; i++) {
        const ty = h * (0.14 + r() * 0.68);
        const spread = w * (0.06 + ((ty / h) - 0.1) * 0.42);
        const tx = cx + (r() * 2 - 1) * spread;
        g.fillStyle = colors[i % colors.length];
        circ(g, tx, ty, w * 0.028);
        g.fillStyle = 'rgba(255,255,255,0.7)';
        circ(g, tx - w * 0.008, ty - w * 0.008, w * 0.008);
      }
      // star
      g.save();
      g.translate(cx, h * 0.04);
      g.fillStyle = '#ffd23f';
      g.shadowColor = '#fff3a0';
      g.shadowBlur = 14;
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const rr = k % 2 ? w * 0.04 : w * 0.095;
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.closePath();
      g.fill();
      g.restore();
    }
  }

  function makeSprites() {
    seed = 99;
    const r = srand;
    const SPR = {};
    SPR.pine = sprite(mk(200, 300, (g, w, h) => drawPine(g, w, h, false, r)), 3200);
    SPR.pine2 = sprite(mk(200, 300, (g, w, h) => drawPine(g, w, h, false, r)), 2500);
    SPR.pineBig = sprite(mk(200, 300, (g, w, h) => drawPine(g, w, h, false, r)), 4400);
    SPR.xmasTree = sprite(mk(220, 320, (g, w, h) => drawPine(g, w, h, true, r)), 3000);

    SPR.cane = sprite(mk(80, 230, (g, w, h) => {
      g.fillStyle = 'rgba(40,60,110,0.25)';
      ell(g, w * 0.62, h - 6, 16, 5);
      const path = () => {
        g.beginPath();
        g.moveTo(w * 0.62, h - 6);
        g.lineTo(w * 0.62, h * 0.27);
        g.arc(w * 0.4, h * 0.27, w * 0.22, 0, Math.PI, true);
        g.lineTo(w * 0.18, h * 0.36);
      };
      g.lineCap = 'round';
      g.lineWidth = 18; g.strokeStyle = '#ffffff'; path(); g.stroke();
      g.setLineDash([11, 11]); g.strokeStyle = '#d8152f'; path(); g.stroke();
      g.setLineDash([]);
      g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,0.55)';
      g.beginPath(); g.moveTo(w * 0.58, h - 12); g.lineTo(w * 0.58, h * 0.3); g.stroke();
      // bow
      g.fillStyle = '#1f8a4c';
      ell(g, w * 0.5, h * 0.45, 12, 7, -0.4);
      ell(g, w * 0.74, h * 0.45, 12, 7, 0.4);
      g.fillStyle = '#e3263b';
      circ(g, w * 0.62, h * 0.455, 6);
    }), 1300);

    SPR.snowman = sprite(mk(190, 270, (g, w, h) => {
      const cx = w / 2;
      g.fillStyle = 'rgba(40,60,110,0.25)';
      ell(g, cx, h - 8, 70, 10);
      const ball = (y, rr) => {
        const gr = g.createRadialGradient(cx - rr * 0.35, y - rr * 0.4, rr * 0.2, cx, y, rr);
        gr.addColorStop(0, '#ffffff');
        gr.addColorStop(1, '#c5d6f0');
        g.fillStyle = gr;
        circ(g, cx, y, rr);
      };
      // arms
      g.strokeStyle = '#5a3a1e'; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(cx - 30, 140); g.lineTo(cx - 82, 104); g.moveTo(cx - 66, 115); g.lineTo(cx - 76, 92); g.stroke();
      g.beginPath(); g.moveTo(cx + 30, 140); g.lineTo(cx + 82, 108); g.moveTo(cx + 68, 117); g.lineTo(cx + 84, 98); g.stroke();
      ball(208, 56); ball(138, 40); ball(80, 30);
      // scarf
      g.fillStyle = '#d8152f';
      g.beginPath(); g.ellipse(cx, 106, 30, 9, 0, 0, Math.PI * 2); g.fill();
      g.fillRect(cx + 8, 106, 14, 40);
      g.fillStyle = '#ffffff';
      g.fillRect(cx + 8, 122, 14, 4); g.fillRect(cx + 8, 134, 14, 4);
      // hat
      g.fillStyle = '#1b1b24';
      g.fillRect(cx - 34, 50, 68, 9);
      g.fillRect(cx - 22, 12, 44, 42);
      g.fillStyle = '#d8152f';
      g.fillRect(cx - 22, 42, 44, 8);
      g.fillStyle = '#1f8a4c';
      ell(g, cx + 14, 44, 7, 4, 0.5);
      // face
      g.fillStyle = '#1b1b24';
      circ(g, cx - 10, 74, 3.6); circ(g, cx + 10, 74, 3.6);
      for (let i = 0; i < 5; i++) circ(g, cx - 13 + i * 6.5, 93 + Math.sin(i / 4 * Math.PI) * 4, 2.2);
      circ(g, cx, 130, 4); circ(g, cx, 148, 4); circ(g, cx, 194, 5); circ(g, cx, 216, 5);
      g.fillStyle = '#ff8a1f';
      g.beginPath(); g.moveTo(cx, 80); g.lineTo(cx + 26, 85); g.lineTo(cx, 87); g.fill();
    }), 1500);

    SPR.lamp = sprite(mk(130, 360, (g, w, h) => {
      const cx = w / 2;
      const glow = g.createRadialGradient(cx, 64, 4, cx, 64, 62);
      glow.addColorStop(0, 'rgba(255,224,150,0.85)');
      glow.addColorStop(0.4, 'rgba(255,200,110,0.3)');
      glow.addColorStop(1, 'rgba(255,190,100,0)');
      g.fillStyle = glow;
      g.fillRect(0, 0, w, 130);
      g.fillStyle = '#1d2433';
      g.fillRect(cx - 5, 88, 10, h - 100);
      g.fillRect(cx - 14, h - 18, 28, 14);
      g.fillStyle = '#ffe9a8';
      g.beginPath(); g.moveTo(cx - 16, 46); g.lineTo(cx + 16, 46); g.lineTo(cx + 12, 84); g.lineTo(cx - 12, 84); g.fill();
      g.strokeStyle = '#1d2433'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(cx - 16, 46); g.lineTo(cx + 16, 46); g.lineTo(cx + 12, 84); g.lineTo(cx - 12, 84); g.closePath(); g.stroke();
      g.beginPath(); g.moveTo(cx, 46); g.lineTo(cx, 84); g.stroke();
      g.fillStyle = '#1d2433';
      g.beginPath(); g.moveTo(cx - 22, 48); g.lineTo(cx, 30); g.lineTo(cx + 22, 48); g.fill();
      g.fillStyle = '#ffffff';
      ell(g, cx, 34, 16, 6);
      // wreath
      g.strokeStyle = '#1f7a45'; g.lineWidth = 9;
      g.beginPath(); g.arc(cx, 170, 17, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#e3263b';
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; circ(g, cx + Math.cos(a) * 17, 170 + Math.sin(a) * 17, 3); }
      ell(g, cx - 7, 190, 7, 5, 0.5); ell(g, cx + 7, 190, 7, 5, -0.5);
      g.fillStyle = 'rgba(40,60,110,0.25)';
      ell(g, cx, h - 4, 24, 4);
    }), 2700);

    SPR.house = sprite(mk(420, 340, (g, w, h) => {
      g.fillStyle = 'rgba(40,60,110,0.25)';
      ell(g, w / 2, h - 10, 200, 14);
      // glow
      const glow = g.createRadialGradient(w / 2, 230, 10, w / 2, 230, 220);
      glow.addColorStop(0, 'rgba(255,200,110,0.35)');
      glow.addColorStop(1, 'rgba(255,200,110,0)');
      g.fillStyle = glow; g.fillRect(0, 60, w, h - 60);
      // walls
      const wg = g.createLinearGradient(0, 150, 0, 330);
      wg.addColorStop(0, '#b06b35'); wg.addColorStop(1, '#8a4f24');
      g.fillStyle = wg;
      g.fillRect(50, 150, 320, 175);
      // chimney
      g.fillStyle = '#7a4320'; g.fillRect(290, 40, 42, 80);
      g.fillStyle = '#ffffff'; ell(g, 311, 40, 26, 9);
      // roof
      g.fillStyle = '#6e3b1b';
      g.beginPath(); g.moveTo(24, 166); g.lineTo(210, 34); g.lineTo(396, 166); g.closePath(); g.fill();
      // snow on roof
      g.fillStyle = '#f4f9ff';
      g.beginPath(); g.moveTo(14, 160); g.lineTo(210, 22); g.lineTo(406, 160);
      for (let i = 0; i <= 12; i++) {
        const x = 406 - (i * 392) / 12;
        g.quadraticCurveTo(x + 16, 176 + (i % 2) * 8, x, 166);
      }
      g.closePath(); g.fill();
      // icing scallops on walls
      g.strokeStyle = '#ffffff'; g.lineWidth = 5;
      g.beginPath();
      for (let i = 0; i < 16; i++) { const x = 50 + i * 20; g.moveTo(x, 312); g.quadraticCurveTo(x + 10, 324, x + 20, 312); }
      g.stroke();
      // candy dots
      const cc = ['#e3263b', '#3fa9f5', '#ffd23f', '#2bbf6a'];
      for (let i = 0; i < 9; i++) { g.fillStyle = cc[i % 4]; circ(g, 68 + i * 36, 178, 6); }
      // windows
      const win = (x, y) => {
        const wgl = g.createRadialGradient(x + 32, y + 30, 4, x + 32, y + 30, 46);
        wgl.addColorStop(0, '#fff2b8'); wgl.addColorStop(1, '#ffb43d');
        g.fillStyle = wgl; g.fillRect(x, y, 64, 58);
        g.strokeStyle = '#ffffff'; g.lineWidth = 7; g.strokeRect(x, y, 64, 58);
        g.lineWidth = 4; g.strokeStyle = '#7a4320';
        g.beginPath(); g.moveTo(x + 32, y); g.lineTo(x + 32, y + 58); g.moveTo(x, y + 29); g.lineTo(x + 64, y + 29); g.stroke();
        g.fillStyle = '#ffffff'; ell(g, x + 32, y + 62, 38, 7);
      };
      win(78, 206); win(278, 206);
      // door
      g.fillStyle = '#c8102e';
      g.beginPath(); g.moveTo(178, 325); g.lineTo(178, 240); g.arc(210, 240, 32, Math.PI, 0); g.lineTo(242, 325); g.fill();
      g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.stroke();
      g.strokeStyle = '#1f7a45'; g.lineWidth = 7;
      g.beginPath(); g.arc(210, 252, 13, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#ffd23f'; circ(g, 232, 285, 4);
      // ground snow
      g.fillStyle = '#f4f9ff';
      g.beginPath(); g.moveTo(30, h - 4);
      g.quadraticCurveTo(120, h - 30, 210, h - 14); g.quadraticCurveTo(300, h - 34, 392, h - 4); g.fill();
    }), 3400);

    const chevron = (dir) => sprite(mk(160, 200, (g, w, h) => {
      g.fillStyle = 'rgba(40,60,110,0.25)'; ell(g, w / 2, h - 4, 20, 4);
      g.fillStyle = '#3a4152'; g.fillRect(w / 2 - 5, 90, 10, h - 92);
      g.fillStyle = '#c8102e';
      g.beginPath(); g.roundRect(8, 14, w - 16, 84, 10); g.fill();
      g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.stroke();
      g.strokeStyle = '#ffffff'; g.lineWidth = 11; g.lineJoin = 'round'; g.lineCap = 'round';
      for (let k = 0; k < 2; k++) {
        const x = w / 2 - 22 + k * 34;
        g.beginPath();
        if (dir > 0) { g.moveTo(x - 10, 34); g.lineTo(x + 10, 56); g.lineTo(x - 10, 78); }
        else { g.moveTo(x + 10, 34); g.lineTo(x - 10, 56); g.lineTo(x + 10, 78); }
        g.stroke();
      }
      g.fillStyle = '#f4f9ff';
      g.beginPath(); g.moveTo(10, 18);
      g.quadraticCurveTo(40, 0, 80, 10); g.quadraticCurveTo(120, 0, 150, 18); g.lineTo(150, 24); g.lineTo(10, 24); g.fill();
    }), 1150);
    SPR.chevR = chevron(1);
    SPR.chevL = chevron(-1);

    SPR.gifts = sprite(mk(240, 160, (g, w, h) => {
      g.fillStyle = '#f4f9ff';
      g.beginPath(); g.moveTo(0, h); g.quadraticCurveTo(w / 2, h - 50, w, h); g.fill();
      const box = (x, y, bw, bh, c, rb) => {
        g.fillStyle = c; g.fillRect(x, y - bh, bw, bh);
        g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x + bw * 0.72, y - bh, bw * 0.28, bh);
        g.fillStyle = rb; g.fillRect(x + bw * 0.42, y - bh, bw * 0.16, bh); g.fillRect(x, y - bh * 0.6, bw, bh * 0.14);
        ell(g, x + bw * 0.4, y - bh - 5, bw * 0.14, 6, -0.4); ell(g, x + bw * 0.6, y - bh - 5, bw * 0.14, 6, 0.4);
      };
      box(20, 150, 70, 62, '#2e9e4f', '#ffd23f');
      box(150, 152, 64, 54, '#2f6fd6', '#ffffff');
      box(80, 148, 80, 80, '#d62839', '#ffd23f');
      box(52, 88, 46, 36, '#8e44ad', '#ffffff');
      box(128, 68, 40, 34, '#f2c230', '#d62839');
    }), 950);

    const banner = (text, sub) => sprite(mk(1000, 520, (g, w, h) => {
      const post = (x) => {
        g.save();
        g.beginPath(); g.rect(x - 18, 30, 36, h - 30); g.clip();
        g.fillStyle = '#ffffff'; g.fillRect(x - 18, 30, 36, h - 30);
        g.strokeStyle = '#d8152f'; g.lineWidth = 14;
        for (let y = 0; y < h + 40; y += 40) { g.beginPath(); g.moveTo(x - 30, y + 30); g.lineTo(x + 30, y); g.stroke(); }
        g.restore();
        g.fillStyle = '#ffd23f'; circ(g, x, 28, 22);
        g.fillStyle = 'rgba(255,255,255,0.7)'; circ(g, x - 7, 21, 6);
      };
      post(40); post(960);
      // banner cloth
      g.fillStyle = '#b00d22';
      g.beginPath(); g.moveTo(58, 52); g.lineTo(942, 52); g.lineTo(942, 176);
      for (let i = 0; i < 22; i++) { const x = 942 - i * (884 / 22); g.quadraticCurveTo(x - 20, 196, x - 884 / 22, 176); }
      g.closePath(); g.fill();
      g.strokeStyle = '#f2c14e'; g.lineWidth = 8;
      g.strokeRect(70, 62, 860, 102);
      g.font = 'bold 74px Georgia, "Times New Roman", serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#5e0612'; g.fillText(text, w / 2 + 3, 117);
      g.fillStyle = '#ffd23f'; g.fillText(text, w / 2, 113);
      if (sub) { g.font = 'bold 26px system-ui, sans-serif'; g.fillStyle = '#ffffff'; g.fillText(sub, w / 2, 152); }
      // snow on top
      g.fillStyle = '#f4f9ff';
      g.beginPath(); g.moveTo(54, 56);
      for (let i = 0; i <= 18; i++) { const x = 54 + i * (892 / 18); g.quadraticCurveTo(x - 25, 30 + (i % 2) * 10, x, 52); }
      g.lineTo(946, 60); g.lineTo(54, 60); g.fill();
      // string lights
      const cols = ['#ff4d5e', '#ffd23f', '#5cd0ff', '#6dff9a', '#ff9df0'];
      g.strokeStyle = '#1f3a2a'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(60, 200); g.quadraticCurveTo(500, 290, 940, 200); g.stroke();
      for (let i = 1; i < 24; i++) {
        const tt = i / 24;
        const x = (1 - tt) * (1 - tt) * 60 + 2 * (1 - tt) * tt * 500 + tt * tt * 940;
        const y = (1 - tt) * (1 - tt) * 200 + 2 * (1 - tt) * tt * 290 + tt * tt * 200;
        g.fillStyle = cols[i % cols.length];
        g.shadowColor = cols[i % cols.length]; g.shadowBlur = 12;
        ell(g, x, y + 9, 6, 9);
      }
      g.shadowBlur = 0;
    }), 2700);
    SPR.bannerStart = banner('AJA, PUKKI, AJA!', 'Vie jokainen lahja joulukylään');
    SPR.bannerFinish = banner('HYVÄÄ JOULUA!', 'Joulukylä');
    return SPR;
  }

  // ---------- track ----------
  let segments = [];
  let finishIndex = 0, finishZ = 0, startZ = 0, villageStart = 0;
  const START_INDEX = 24;

  const lastY = () => (segments.length ? segments[segments.length - 1].p2.world.y : 0);
  function addSegment(curve, y) {
    const n = segments.length;
    segments.push({
      index: n, curve, color: Math.floor(n / RUMBLE_LEN) % 2, sprites: [], fog: 1, clip: 0, x1: 0, x2: 0, checker: false,
      p1: { world: { y: lastY(), z: n * SEG_LEN }, camera: { x: 0, y: 0, z: 0 }, screen: { x: 0, y: 0, w: 0, scale: 0 } },
      p2: { world: { y, z: (n + 1) * SEG_LEN }, camera: { x: 0, y: 0, z: 0 }, screen: { x: 0, y: 0, w: 0, scale: 0 } },
    });
  }
  function addRoad(enter, hold, leave, curve, height) {
    const startY = lastY();
    const endY = startY + height * SEG_LEN;
    const total = enter + hold + leave;
    for (let i = 0; i < enter; i++) addSegment(easeIn(0, curve, i / enter), easeInOut(startY, endY, (i + 1) / total));
    for (let i = 0; i < hold; i++) addSegment(curve, easeInOut(startY, endY, (enter + i + 1) / total));
    for (let i = 0; i < leave; i++) addSegment(easeInOut(curve, 0, i / leave), easeInOut(startY, endY, (enter + hold + i + 1) / total));
  }
  const straight = (n) => addRoad(0, n, 0, 0, 0);
  const C = { E: 2, M: 3.5, H: 5.5 };
  const HL = { L: 20, M: 40, H: 60 };

  function buildTrack(SPR) {
    segments = [];
    straight(60);
    addRoad(40, 60, 40, C.E, 0);
    addRoad(40, 40, 40, 0, HL.L);
    addRoad(40, 40, 40, -C.E, -HL.L);
    straight(30);
    addRoad(30, 40, 30, -C.M, 0);
    addRoad(30, 40, 30, C.M, HL.L);
    addRoad(30, 40, 30, -C.M, -HL.L);
    addRoad(60, 60, 60, 0, HL.M);
    addRoad(40, 60, 60, C.M, -HL.M);
    for (let i = 0; i < 6; i++) addRoad(15, 15, 15, 0, i % 2 ? -6 : 7);
    addRoad(40, 50, 40, -C.M, HL.L);
    straight(20);
    addRoad(40, 40, 40, C.H, 0);
    straight(20);
    addRoad(40, 40, 40, -C.H, -HL.L);
    addRoad(30, 30, 30, C.H, 0);
    addRoad(30, 30, 30, -C.H, 0);
    addRoad(60, 80, 60, C.E, HL.H);
    addRoad(50, 80, 80, -C.M, -HL.H);
    addRoad(30, 40, 30, C.E, 0);
    villageStart = segments.length;
    straight(110);
    finishIndex = segments.length - 10;
    straight(DRAW_DIST + 120);

    finishZ = finishIndex * SEG_LEN;
    startZ = (START_INDEX - 6) * SEG_LEN;
    for (let k = 0; k < 2; k++) { segments[START_INDEX + k].checker = true; segments[finishIndex + k].checker = true; }

    // decorations
    seed = 2024;
    const put = (n, spr, offset) => { if (n >= 0 && n < segments.length) segments[n].sprites.push({ spr, offset }); };
    const side = () => (srand() < 0.5 ? -1 : 1);
    for (let n = 2; n < segments.length; n++) {
      const village = n >= villageStart - 20;
      if (!village) {
        if (n % 10 === 0) { put(n, SPR.cane, -1.2); put(n, SPR.cane, 1.2); }
        if (srand() < 0.42) put(n, srand() < 0.75 ? SPR.pine : srand() < 0.5 ? SPR.pine2 : SPR.pineBig, -(1.5 + srand() * 3.2));
        if (srand() < 0.42) put(n, srand() < 0.75 ? SPR.pine : srand() < 0.5 ? SPR.pine2 : SPR.pineBig, 1.5 + srand() * 3.2);
        if (srand() < 0.012) put(n, SPR.snowman, side() * (1.45 + srand() * 0.5));
        if (srand() < 0.008) put(n, SPR.gifts, side() * 1.4);
        if (srand() < 0.012) put(n, SPR.xmasTree, side() * (1.6 + srand() * 1.5));
      } else {
        if (n % 8 === 0) { put(n, SPR.lamp, -1.28); put(n, SPR.lamp, 1.28); }
        if (n % 24 === 0) put(n, SPR.house, -(1.75 + srand() * 0.5));
        if (n % 24 === 12) put(n, SPR.house, 1.75 + srand() * 0.5);
        if (n % 24 === 6) put(n, srand() < 0.5 ? SPR.xmasTree : SPR.snowman, -1.5);
        if (n % 24 === 18) put(n, srand() < 0.5 ? SPR.xmasTree : SPR.gifts, 1.5);
        if (srand() < 0.25) put(n, SPR.pine, side() * (4 + srand() * 2));
      }
    }
    // curve warning chevrons on the outside of sharp curves
    for (let n = 1; n < segments.length; n++) {
      const c = segments[n].curve, pc = segments[n - 1].curve;
      if (Math.abs(c) >= 2.5 && Math.abs(pc) < 2.5) {
        const spr = c > 0 ? SPR.chevR : SPR.chevL;
        const off = c > 0 ? -1.25 : 1.25;
        for (let k = -18; k <= 18; k += 9) put(n + k, spr, off);
      }
    }
    put(START_INDEX, SPR.bannerStart, 0);
    put(finishIndex, SPR.bannerFinish, 0);
    for (let k = -30; k <= 30; k += 15) { put(finishIndex + k, SPR.gifts, -1.42); put(finishIndex + k + 7, SPR.gifts, 1.42); }
  }

  const findSegment = (z) => segments[clamp(Math.floor(z / SEG_LEN), 0, segments.length - 1)];

  // ---------- background layers ----------
  let skyCanvas = null, mtnFar = null, mtnNear = null, forest = null, stars = [];
  function periodic(x, tw, terms) {
    let v = 0;
    for (const [k, a, ph] of terms) v += a * Math.sin((2 * Math.PI * k * x) / tw + ph);
    return v;
  }
  function buildBackground() {
    const sh = Math.ceil(horizonY + 4);
    skyCanvas = mk(Math.ceil(W * DPR), Math.ceil(sh * DPR), (g, w, h) => {
      g.scale(DPR, DPR);
      const gr = g.createLinearGradient(0, 0, 0, sh);
      gr.addColorStop(0, '#040921');
      gr.addColorStop(0.45, '#12245a');
      gr.addColorStop(1, 'rgb(' + COL.fog.join(',') + ')');
      g.fillStyle = gr;
      g.fillRect(0, 0, W, sh);
      seed = 5;
      for (let i = 0; i < 220; i++) {
        const x = srand() * W, y = srand() * sh * 0.85;
        const a = 0.3 + srand() * 0.7 * (1 - y / sh);
        g.fillStyle = 'rgba(255,255,255,' + a.toFixed(2) + ')';
        g.fillRect(x, y, srand() < 0.1 ? 2 : 1.2, srand() < 0.1 ? 2 : 1.2);
      }
      // moon
      const mx = W * 0.8, my = sh * 0.22, mr = Math.max(14, Math.min(W, H) * 0.045);
      const glow = g.createRadialGradient(mx, my, mr * 0.5, mx, my, mr * 5);
      glow.addColorStop(0, 'rgba(255,250,220,0.35)');
      glow.addColorStop(1, 'rgba(255,250,220,0)');
      g.fillStyle = glow; g.fillRect(mx - mr * 5, my - mr * 5, mr * 10, mr * 10);
      g.fillStyle = '#fdf6dc';
      g.beginPath(); g.arc(mx, my, mr, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(200,190,160,0.35)';
      g.beginPath(); g.arc(mx - mr * 0.3, my - mr * 0.2, mr * 0.22, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(mx + mr * 0.35, my + mr * 0.3, mr * 0.15, 0, Math.PI * 2); g.fill();
    });
    seed = 17;
    stars = [];
    for (let i = 0; i < 26; i++) stars.push({ x: srand() * W, y: srand() * horizonY * 0.7, p: srand() * 6.28 });

    const TW = Math.ceil(Math.max(W, H) * 1.6);
    const fh = Math.ceil(horizonY * 0.5);
    mtnFar = mk(TW, fh, (g, w, h) => {
      const terms = [[2, 0.18, 0.3], [3, 0.12, 1.7], [5, 0.08, 0.4], [9, 0.04, 2.2], [14, 0.025, 1.1]];
      g.beginPath(); g.moveTo(0, h);
      for (let x = 0; x <= w; x += 4) g.lineTo(x, h * (0.5 - periodic(x, w, terms)));
      g.lineTo(w, h); g.closePath();
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#d9e4fb'); gr.addColorStop(0.35, '#7f95c9'); gr.addColorStop(1, 'rgb(' + COL.fog.join(',') + ')');
      g.fillStyle = gr; g.fill();
    });
    const nh = Math.ceil(horizonY * 0.32);
    mtnNear = mk(TW, nh, (g, w, h) => {
      const terms = [[3, 0.16, 2.0], [4, 0.12, 0.2], [7, 0.07, 1.4], [11, 0.04, 0.8]];
      g.beginPath(); g.moveTo(0, h);
      for (let x = 0; x <= w; x += 4) g.lineTo(x, h * (0.48 - periodic(x, w, terms)));
      g.lineTo(w, h); g.closePath();
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#a9bce6'); gr.addColorStop(0.5, '#5a71ab'); gr.addColorStop(1, 'rgb(' + COL.fog.join(',') + ')');
      g.fillStyle = gr; g.fill();
    });
    const fhh = Math.ceil(Math.max(18, horizonY * 0.16));
    forest = mk(TW, fhh, (g, w, h) => {
      g.fillStyle = '#2a3c6c';
      const count = Math.round(w / 9);
      seed = 31;
      for (let i = 0; i < count; i++) {
        const x = (i * w) / count;
        const th = h * (0.45 + srand() * 0.5);
        const tw = th * 0.45;
        g.beginPath(); g.moveTo(x, h - th); g.lineTo(x + tw / 2, h); g.lineTo(x - tw / 2, h); g.fill();
      }
      g.fillRect(0, h - 3, w, 3);
      for (let i = 0; i < count / 6; i++) {
        g.fillStyle = srand() < 0.5 ? '#ffd67a' : '#ffb347';
        g.fillRect(srand() * w, h - 2 - srand() * h * 0.25, 2, 2);
      }
    });
  }

  // ---------- state ----------
  let SPR = null;
  let state = 'menu', pausedFrom = null;
  let pz = 0, speed = 0, playerX = 0, vx = 0, lean = 0, raceTime = 0, countdown = 0, stateT = 0;
  let t = 0, animT = 0, bgOff = 0, presentsOn = true, crashSide = 1, lastCount = 0;
  let overShown = false, winShown = false, danger = 0, shake = 0;
  let particles = [], fireworks = [], flakes = [];
  let spawnPending = false, dScreenX = 0, maxAbsX = 0, maxSpeed = 0;
  const keys = { left: false, right: false };
  const pointers = new Map();
  const DEER = [
    { ahead: 2100, lat: -330, phase: 0 },
    { ahead: 2100, lat: 330, phase: 1.4 },
    { ahead: 3400, lat: -330, phase: 2.2 },
    { ahead: 3400, lat: 330, phase: 0.6 },
    { ahead: 4700, lat: 0, phase: 1.8, rudolph: true },
  ];

  function steerInput() {
    let l = keys.left, r = keys.right;
    for (const s of pointers.values()) { if (s < 0) l = true; else r = true; }
    hintL.classList.toggle('on', l);
    hintR.classList.toggle('on', r);
    return (r ? 1 : 0) - (l ? 1 : 0);
  }
  function autoSteer() {
    const seg = findSegment(pz + SEG_LEN * 6);
    const sp = speed / 50;
    const need = seg.curve * CENT * sp * sp;
    const desired = need - playerX * 1.6;
    const err = desired - vx;
    return Math.abs(err) < 0.1 ? 0 : Math.sign(err);
  }

  function resetRun() {
    pz = startZ; speed = 0; playerX = 0; vx = 0; lean = 0; raceTime = 0;
    presentsOn = true; particles = []; fireworks = []; overShown = false; winShown = false;
    danger = 0; shake = 0; maxAbsX = 0; maxSpeed = 0;
  }

  // ---------- update ----------
  function update(dt) {
    t += dt; stateT += dt;
    const seg = findSegment(pz);
    let input = 0;
    if (state === 'menu') {
      speed = lerp(speed, 34, dt * 0.8);
      input = autoSteer();
    } else if (state === 'countdown') {
      speed = 0;
      countdown -= dt;
      const c = Math.ceil(countdown);
      if (c !== lastCount && c > 0) { lastCount = c; Snd.beep(660, 0.15); }
      if (countdown <= 0) { setState('play'); Snd.beep(990, 0.35); Snd.startMusic(); }
    } else if (state === 'play') {
      raceTime += dt;
      const slope = (seg.p2.world.y - seg.p1.world.y) / SEG_LEN;
      const prog = clamp((pz - startZ) / (finishZ - startZ), 0, 1);
      const cruise = 40 + prog * 10;
      const accel = stateT < 1.5 ? 30 : 0; // initial push-off
      speed += (accel - slope * GRAV - (speed - cruise) * DRAG) * dt;
      speed = clamp(speed, stateT < 1.5 ? 0 : MIN_SPEED, MAX_SPEED);
      input = AUTOPILOT ? autoSteer() : steerInput();
    } else if (state === 'crash') {
      speed = Math.max(0, speed - 55 * dt);
      if (!overShown && stateT > 1.9) showOver();
    } else if (state === 'win') {
      speed = Math.max(0, speed - 20 * dt);
      if (Math.random() < dt * 3) spawnFirework();
      if (!winShown && stateT > 1.6) showWin();
    }

    pz += speed * SEG_LEN * dt;
    if (state === 'menu' && pz > 520 * SEG_LEN) pz = startZ;
    pz = Math.min(pz, (segments.length - DRAW_DIST - 2) * SEG_LEN);

    // icy lateral physics
    const sp = speed / 50;
    const drift = seg.curve * CENT * sp * sp;
    vx += input * STEER * dt;
    vx -= vx * (state === 'crash' ? 3.5 : GRIP) * dt;
    const oldX = playerX;
    if (state === 'win') {
      playerX = lerp(playerX, 0, dt * 1.5);
      vx = lerp(vx, 0, dt * 3);
    } else {
      playerX += (vx - drift) * dt;
    }
    if (state === 'menu') playerX = clamp(playerX, -0.8, 0.8);
    dScreenX = (playerX - oldX) * (ROAD_W / camH) * S;

    let leanTarget = clamp(vx * 0.12 + drift * 0.04, -0.22, 0.22);
    if (state === 'crash') leanTarget = crashSide * Math.min(0.6, stateT * 1.2);
    lean = lerp(lean, leanTarget, Math.min(1, dt * 8));
    animT += dt * (0.2 + speed / 40);
    bgOff += seg.curve * speed * dt * 0.0012;

    danger = state === 'play' ? clamp((Math.abs(playerX) - 0.62) / 0.36, 0, 1) : 0;
    shake = Math.max(0, shake - dt * 2.5);

    if (state === 'play') {
      maxAbsX = Math.max(maxAbsX, Math.abs(playerX));
      maxSpeed = Math.max(maxSpeed, speed);
      if (Math.abs(playerX) > EDGE) crash();
      else if (pz >= finishZ) win();
    }

    updateParticles(dt, seg);
  }

  function setState(s) { state = s; stateT = 0; }

  function crash() {
    setState('crash');
    crashSide = playerX > 0 ? 1 : -1;
    vx = crashSide * Math.max(1.2, Math.abs(vx));
    presentsOn = false;
    spawnPending = true;
    shake = 1;
    Snd.stopMusic();
    Snd.crash();
    try { if (navigator.vibrate) navigator.vibrate([80, 60, 160]); } catch (e) { /* ignore */ }
    hint.classList.add('hidden');
  }
  function win() {
    setState('win');
    Snd.stopMusic();
    Snd.win();
    hint.classList.add('hidden');
    for (let i = 0; i < 4; i++) spawnFirework();
  }

  // ---------- particles ----------
  function initFlakes() {
    const n = Math.min(240, Math.round((W * H) / 3500));
    flakes = [];
    for (let i = 0; i < n; i++) flakes.push({ x: rand(0, W), y: rand(0, H), r: rand(0.7, 2.6), v: rand(25, 70), p: rand(0, 6.28) });
  }
  function updateParticles(dt, seg) {
    const wind = -seg.curve * speed * 0.9;
    const cx = W / 2, cy = horizonY;
    for (const f of flakes) {
      const z = f.r / 2.6;
      f.y += (f.v + speed * 4 * z) * dt;
      f.x += (Math.sin(t * 1.3 + f.p) * 14 + wind * z + (f.x - cx) * speed * 0.012 * z) * dt;
      f.y += (f.y - cy) * speed * 0.004 * z * dt;
      if (f.y > H + 5 || f.x < -10 || f.x > W + 10) { f.y = rand(-20, H * 0.5); f.x = rand(0, W); }
    }
    for (const p of particles) {
      p.x += (p.vx * dt) - dScreenX;
      if (!p.rest) {
        p.vy += 1500 * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.y > p.ground) {
          p.y = p.ground; p.vy *= -0.32; p.vx *= 0.55; p.vr *= 0.5;
          if (Math.abs(p.vy) < 60) { p.rest = true; p.vy = 0; }
        }
      } else {
        p.vx *= 0.9;
      }
    }
    for (let i = fireworks.length - 1; i >= 0; i--) {
      const f = fireworks[i];
      f.life -= dt;
      f.vy += 70 * dt;
      f.x += f.vx * dt; f.y += f.vy * dt;
      f.vx *= 0.985; f.vy *= 0.985;
      if (f.life <= 0) fireworks.splice(i, 1);
    }
  }
  function spawnFirework() {
    const x = rand(W * 0.15, W * 0.85), y = rand(horizonY * 0.2, horizonY * 0.8);
    const hue = Math.floor(rand(0, 360));
    const n = 46;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, s = rand(60, 170) * Math.min(1.5, Math.max(W, H) / 700);
      fireworks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(1, 1.6), max: 1.6, c: 'hsl(' + (hue + rand(-20, 20)) + ',100%,65%)' });
    }
    Snd.pop();
  }

  // ---------- rendering ----------
  function poly(x1, y1, x2, y2, x3, y3, x4, y4) {
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
    ctx.closePath(); ctx.fill();
  }
  function project(p, camX, camY, camZ) {
    p.camera.x = camX;
    p.camera.y = p.world.y - camY;
    p.camera.z = p.world.z - camZ;
    const sc = CAM_DEPTH / p.camera.z;
    p.screen.scale = sc;
    p.screen.x = W / 2 + sc * p.camera.x * S;
    p.screen.y = horizonY - sc * p.camera.y * S;
    p.screen.w = sc * ROAD_W * S;
  }

  function renderSegment(s) {
    const a = s.p1.screen, b = s.p2.screen;
    const f = 1 - s.fog;
    const alt = s.color;
    const y1 = a.y, y2 = b.y;
    ctx.fillStyle = mix(alt ? COL.snowD : COL.snowL, COL.fog, f);
    ctx.fillRect(0, y2, W, y1 - y2 + 1);
    const r1 = a.w * 0.15, r2 = b.w * 0.15;
    ctx.fillStyle = mix(alt ? COL.rumR : COL.rumW, COL.fog, f);
    poly(a.x - a.w - r1, y1, a.x - a.w, y1, b.x - b.w, y2, b.x - b.w - r2, y2);
    poly(a.x + a.w + r1, y1, a.x + a.w, y1, b.x + b.w, y2, b.x + b.w + r2, y2);
    ctx.fillStyle = mix(alt ? COL.roadD : COL.roadL, COL.fog, f);
    poly(a.x - a.w, y1, a.x + a.w, y1, b.x + b.w, y2, b.x - b.w, y2);
    if (s.checker) {
      const n = 10;
      for (let k = 0; k < n; k++) {
        if ((k + s.index) % 2) continue;
        const u0 = -1 + (2 * k) / n, u1 = -1 + (2 * (k + 1)) / n;
        ctx.fillStyle = mix(COL.black, COL.fog, f);
        poly(a.x + u0 * a.w, y1, a.x + u1 * a.w, y1, b.x + u1 * b.w, y2, b.x + u0 * b.w, y2);
      }
      return;
    }
    // sled tracks in the ice
    ctx.fillStyle = mix(COL.track, COL.fog, f);
    for (let k = -1; k <= 1; k += 2) {
      const o = k * 0.42;
      const t1 = a.w * 0.03, t2 = b.w * 0.03;
      poly(a.x + o * a.w - t1, y1, a.x + o * a.w + t1, y1, b.x + o * b.w + t2, y2, b.x + o * b.w - t2, y2);
    }
    // icy glints
    if (alt && s.index % 2) {
      const o = Math.sin(s.index * 1.7) * 0.6;
      const t1 = a.w * 0.09, t2 = b.w * 0.09;
      ctx.fillStyle = mix(COL.shine, COL.fog, f);
      poly(a.x + o * a.w - t1, y1, a.x + o * a.w + t1, y1, b.x + o * b.w + t2 * 0.4, y2, b.x + o * b.w - t2 * 0.4, y2);
    }
  }

  function drawLayer(img, rate, y) {
    if (!img) return;
    const tw = img.width;
    let x0 = -(((bgOff * rate * tw) % tw) + tw) % tw;
    for (let x = x0; x < W; x += tw) ctx.drawImage(img, x, y);
  }

  function drawBackground() {
    ctx.drawImage(skyCanvas, 0, 0, W, Math.ceil(horizonY + 4));
    // twinkling stars
    for (const s of stars) {
      const a = 0.5 + 0.5 * Math.sin(t * 2.2 + s.p * 3);
      ctx.fillStyle = 'rgba(255,255,240,' + (a * 0.9).toFixed(2) + ')';
      ctx.fillRect(s.x, s.y, 2, 2);
    }
    // aurora borealis
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const shift = bgOff * W * 0.25;
    for (let r = 0; r < 2; r++) {
      const baseY = horizonY * (0.22 + r * 0.16);
      const amp = horizonY * 0.07;
      for (let k = 0; k < 4; k++) {
        ctx.beginPath();
        for (let x = -30; x <= W + 30; x += 24) {
          const xx = x + shift;
          const y = baseY + Math.sin(xx * 0.005 + t * 0.25 + r * 2) * amp + Math.sin(xx * 0.013 - t * 0.4 + r) * amp * 0.45;
          if (x === -30) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.lineWidth = horizonY * (0.16 - k * 0.035);
        ctx.strokeStyle = r ? 'rgba(150,90,255,0.035)' : 'rgba(60,255,170,0.05)';
        ctx.stroke();
      }
    }
    ctx.restore();
    drawLayer(mtnFar, 0.4, horizonY - mtnFar.height + 2);
    drawLayer(mtnNear, 0.8, horizonY - mtnNear.height + 2);
    drawLayer(forest, 1.4, horizonY - forest.height + 2);
    ctx.fillStyle = 'rgb(' + COL.fog.join(',') + ')';
    ctx.fillRect(0, horizonY, W, H - horizonY);
  }

  function drawSprite(spr, scale, x, y, ox, clipY, alpha) {
    const dw = spr.ww * scale * S, dh = spr.wh * scale * S;
    if (dw < 1.5 || dh < 1.5) return;
    const dx = x + dw * ox, dy = y - dh;
    if (dx > W || dx + dw < 0) return;
    const clipH = clipY ? Math.max(0, dy + dh - clipY) : 0;
    if (clipH >= dh) return;
    const img = spr.img;
    const sh = img.height * (1 - clipH / dh);
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, 0, 0, img.width, sh, dx, dy, dw, dh - clipH);
    ctx.globalAlpha = 1;
  }

  // ----- Santa's sleigh (rear view) -----
  const PRESENTS = [
    { x: -40, y: -80, w: 13, h: 12, c: '#ff7eb6', r: '#ffffff' },
    { x: -42, y: -64, w: 20, h: 16, c: '#d62839', r: '#ffffff' },
    { x: 22, y: -64, w: 20, h: 15, c: '#1fb5a8', r: '#ffd23f' },
    { x: 30, y: -78, w: 13, h: 13, c: '#f2c230', r: '#2e9e4f' },
    { x: -45, y: -46, w: 24, h: 20, c: '#2e9e4f', r: '#ffd23f' },
    { x: -20, y: -46, w: 22, h: 25, c: '#2f6fd6', r: '#f2f2f2' },
    { x: 4, y: -46, w: 22, h: 19, c: '#f2c230', r: '#d62839' },
    { x: 27, y: -46, w: 18, h: 23, c: '#8e44ad', r: '#ffd23f' },
  ];
  function drawBox(p, rot) {
    ctx.save();
    ctx.translate(p.x + p.w / 2, p.y - p.h / 2);
    ctx.rotate(rot);
    const w = p.w, h = p.h;
    ctx.fillStyle = p.c; ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fillRect(w * 0.22, -h / 2, w * 0.28, h);
    ctx.fillStyle = p.r;
    ctx.fillRect(-w * 0.08, -h / 2, w * 0.16, h);
    ctx.fillRect(-w / 2, -h * 0.08, w, h * 0.16);
    ctx.beginPath(); ctx.ellipse(-w * 0.13, -h / 2 - 2.2, w * 0.15, 2.6, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(w * 0.13, -h / 2 - 2.2, w * 0.15, 2.6, 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawSanta(sway) {
    // coat (back)
    const cg = ctx.createLinearGradient(-28, 0, 28, 0);
    cg.addColorStop(0, '#a50f25'); cg.addColorStop(0.45, '#d81b34'); cg.addColorStop(1, '#9c0d22');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(-27, -48);
    ctx.quadraticCurveTo(-31, -82, -14, -88);
    ctx.lineTo(14, -88);
    ctx.quadraticCurveTo(31, -82, 27, -48);
    ctx.closePath(); ctx.fill();
    // arms / elbows
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#c4142c';
      ctx.beginPath(); ctx.ellipse(s * 25, -74, 8, 13, s * 0.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.ellipse(s * 21, -88, 6, 4, s * -0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#20202a';
      ctx.beginPath(); ctx.arc(s * 19, -93, 4.5, 0, Math.PI * 2); ctx.fill();
    }
    // white collar
    ctx.fillStyle = '#f7f7f7';
    ctx.beginPath(); ctx.ellipse(0, -87, 15, 5, 0, 0, Math.PI * 2); ctx.fill();
    // hair & beard
    ctx.fillStyle = '#f4f4f4';
    ctx.beginPath(); ctx.arc(0, -97, 11, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-10, -91, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(10, -91, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(160,170,190,0.35)';
    ctx.beginPath(); ctx.arc(3, -95, 8, 0, Math.PI * 2); ctx.fill();
    // hat
    ctx.fillStyle = '#d81b34';
    ctx.beginPath();
    ctx.moveTo(-12, -104);
    ctx.quadraticCurveTo(-7, -126, 9 + sway, -130);
    ctx.quadraticCurveTo(6, -118, 12, -104);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(0, -104, 14, 4.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(9 + sway, -130, 4.6, 0, Math.PI * 2); ctx.fill();
  }

  function sledTransform(sx, sy, u, ang) {
    const c = Math.cos(ang), s = Math.sin(ang);
    return (lx, ly) => [sx + (lx * c - ly * s) * u, sy + (lx * s + ly * c) * u];
  }

  function drawSled(sx, sy, u, ang, wob) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle = 'rgba(30,50,110,0.3)';
    ctx.beginPath(); ctx.ellipse(0, 1 * u, 56 * u, 8 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(ang);
    ctx.scale(u, u);
    // runners
    ctx.strokeStyle = '#e3ad3c'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 37, -30); ctx.lineTo(s * 40, -6);
      ctx.quadraticCurveTo(s * 41, 0, s * 47, -1);
      ctx.quadraticCurveTo(s * 54, -3, s * 51, -10);
      ctx.quadraticCurveTo(s * 48, -14, s * 45, -9);
      ctx.stroke();
    }
    drawSanta(Math.sin(animT * 6) * 2 - ang * 18);
    if (presentsOn) {
      // sack
      ctx.fillStyle = '#9b6b3d';
      ctx.beginPath(); ctx.ellipse(-30, -62, 14, 16, -0.25, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7d5530';
      ctx.beginPath(); ctx.ellipse(-34, -76, 6, 4, -0.3, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < PRESENTS.length; i++) {
        const p = PRESENTS[i];
        drawBox(p, Math.sin(animT * 10 + i * 1.7) * (0.02 + wob * 0.14));
      }
    }
    // rear panel
    const g = ctx.createLinearGradient(0, -48, 0, -4);
    g.addColorStop(0, '#e42a3f'); g.addColorStop(1, '#8c0a1f');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-44, -6);
    ctx.quadraticCurveTo(0, -1, 44, -6);
    ctx.lineTo(49, -42);
    ctx.quadraticCurveTo(26, -51, 0, -45);
    ctx.quadraticCurveTo(-26, -51, -49, -42);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
    // gold scroll ornament
    ctx.lineWidth = 2;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.bezierCurveTo(s * 14, -8, s * 30, -18, s * 26, -29);
      ctx.bezierCurveTo(s * 23, -36, s * 14, -33, s * 17, -27);
      ctx.stroke();
    }
    ctx.fillStyle = '#f2c14e';
    ctx.beginPath(); ctx.arc(0, -15, 3, 0, Math.PI * 2); ctx.fill();
    // holly
    ctx.fillStyle = '#1f8a4c';
    ctx.beginPath(); ctx.ellipse(-7, -46, 8, 3.6, -0.35, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(7, -46, 8, 3.6, 0.35, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff2a3d';
    ctx.beginPath(); ctx.arc(-2, -45, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(2.5, -46.5, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0.5, -42.5, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawReindeer(x, y, s, tt, rudolph, clipY) {
    const clipped = clipY < y;
    if (clipped) { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, clipY); ctx.clip(); }
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    const ph = tt * 12;
    const bob = Math.sin(ph * 2) * 1.6;
    ctx.fillStyle = 'rgba(30,50,110,0.28)';
    ctx.beginPath(); ctx.ellipse(0, 0, 24, 5, 0, 0, Math.PI * 2); ctx.fill();
    if (rudolph) {
      const gl = ctx.createRadialGradient(0, -96, 2, 0, -96, 34);
      gl.addColorStop(0, 'rgba(255,70,70,0.9)');
      gl.addColorStop(1, 'rgba(255,40,40,0)');
      ctx.fillStyle = gl;
      ctx.beginPath(); ctx.arc(0, -96, 34, 0, Math.PI * 2); ctx.fill();
    }
    ctx.lineCap = 'round';
    // front legs (further away)
    const f1 = Math.max(0, Math.sin(ph + 1.2)) * 9, f2 = Math.max(0, Math.sin(ph + 1.2 + Math.PI)) * 9;
    ctx.strokeStyle = '#4b2e17'; ctx.lineWidth = 5.5;
    ctx.beginPath(); ctx.moveTo(-7, -44 + bob); ctx.lineTo(-7, -3 - f1); ctx.moveTo(7, -44 + bob); ctx.lineTo(7, -3 - f2); ctx.stroke();
    // hind legs
    const h1 = Math.max(0, Math.sin(ph)) * 10, h2 = Math.max(0, Math.sin(ph + Math.PI)) * 10;
    ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(-13, -48 + bob); ctx.lineTo(-12, -3 - h1); ctx.moveTo(13, -48 + bob); ctx.lineTo(12, -3 - h2); ctx.stroke();
    ctx.fillStyle = '#2a1a0e';
    ctx.beginPath(); ctx.ellipse(-12, -2 - h1, 4.5, 2.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(12, -2 - h2, 4.5, 2.5, 0, 0, Math.PI * 2); ctx.fill();
    // neck / head (further)
    ctx.fillStyle = '#7a4d2a';
    ctx.beginPath(); ctx.ellipse(0, -82 + bob, 9, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-11, -88 + bob, 7, 3, -0.45, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(11, -88 + bob, 7, 3, 0.45, 0, Math.PI * 2); ctx.fill();
    // antlers
    ctx.strokeStyle = '#dcb47e'; ctx.lineWidth = 3.2;
    for (const sd of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sd * 4, -92 + bob);
      ctx.quadraticCurveTo(sd * 14, -102 + bob, sd * 20, -118 + bob);
      ctx.moveTo(sd * 11, -100 + bob); ctx.lineTo(sd * 21, -101 + bob);
      ctx.moveTo(sd * 17, -110 + bob); ctx.lineTo(sd * 26, -112 + bob);
      ctx.moveTo(sd * 17, -110 + bob); ctx.lineTo(sd * 13, -120 + bob);
      ctx.stroke();
    }
    // body
    const bg = ctx.createRadialGradient(-6, -64 + bob, 4, 0, -56 + bob, 26);
    bg.addColorStop(0, '#a06a3c'); bg.addColorStop(1, '#6f4524');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.ellipse(0, -56 + bob, 22, 19, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ecd9b8';
    ctx.beginPath(); ctx.ellipse(0, -51 + bob, 12, 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.ellipse(0, -62 + bob, 5, 6.5, 0, 0, Math.PI * 2); ctx.fill();
    // harness with bells
    ctx.fillStyle = '#b3121f';
    ctx.fillRect(-23, -70 + bob, 46, 5.5);
    ctx.fillStyle = '#f2c14e';
    for (const bx of [-17, 17]) { ctx.beginPath(); ctx.arc(bx, -64 + bob, 3.6, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    if (clipped) ctx.restore();
  }

  function drawPlayer() {
    const u = (SLED_W / camH) * S / 100;
    let sy = playerScreenY;
    if (state === 'play' || state === 'menu') sy += Math.sin(animT * 9) * u * 0.7;
    if (state === 'crash') sy += Math.min(1, stateT * 2) * u * 5;
    const sx = W / 2 + (state === 'crash' ? 0 : 0);
    const P = sledTransform(sx, sy, u, lean);
    // reins
    ctx.strokeStyle = '#5a2d0c';
    ctx.lineWidth = Math.max(1, u * 1.3);
    for (const d of DEER) {
      if (!d.vis || state === 'crash') continue;
      for (const sd of [-1, 1]) {
        const [hx, hy] = P(sd * 19, -93);
        const tx = d.sx + sd * 14 * d.scl, ty = d.sy - 66 * d.scl;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.quadraticCurveTo((hx + tx) / 2, Math.max(hy, ty) + 6 * u, tx, ty);
        ctx.stroke();
      }
    }
    drawSled(sx, sy, u, lean, danger);
    if (spawnPending) {
      spawnPending = false;
      for (const p of PRESENTS) {
        const [px, py] = P(p.x + p.w / 2, p.y - p.h / 2);
        particles.push({
          x: px, y: py, w: p.w * u, h: p.h * u, c: p.c, r: p.r,
          vx: crashSide * rand(80, 380) + rand(-90, 90), vy: rand(-620, -280),
          rot: 0, vr: rand(-9, 9), ground: playerScreenY + rand(-12, 36) * (H / 800), rest: false,
        });
      }
    }
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      const w = p.w, h = p.h;
      ctx.fillStyle = p.c; ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fillRect(w * 0.22, -h / 2, w * 0.28, h);
      ctx.fillStyle = p.r;
      ctx.fillRect(-w * 0.08, -h / 2, w * 0.16, h);
      ctx.fillRect(-w / 2, -h * 0.08, w, h * 0.16);
      ctx.restore();
    }
    if (fireworks.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const f of fireworks) {
        ctx.globalAlpha = clamp(f.life / f.max, 0, 1);
        ctx.fillStyle = f.c;
        ctx.fillRect(f.x - 1.5, f.y - 1.5, 3, 3);
      }
      ctx.restore();
    }
  }

  function drawSnow() {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const f of flakes) {
      if (f.r < 1.4) ctx.fillRect(f.x, f.y, f.r * 1.4, f.r * 1.4);
      else { ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill(); }
    }
  }

  function drawOverlayFx() {
    if (danger > 0) {
      const pulse = 0.6 + 0.4 * Math.sin(t * 14);
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, 'rgba(255,0,30,0)');
      g.addColorStop(1, 'rgba(255,0,30,' + (danger * 0.55 * pulse).toFixed(3) + ')');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      if (danger > 0.35) bigText('VAROVASTI!', H * 0.3, Math.min(W, H) * 0.08, danger);
    }
    if (state === 'countdown') {
      const c = Math.ceil(countdown);
      const frac = countdown - Math.floor(countdown);
      bigText(String(Math.max(1, c)), H * 0.4, Math.min(W, H) * (0.18 + frac * 0.08), 1);
    } else if (state === 'play' && stateT < 0.8) {
      bigText('MENOKSI!', H * 0.4, Math.min(W, H) * 0.2, 1 - stateT / 0.8);
    } else if (state === 'crash' && stateT > 0.3) {
      bigText('VOI EI!', H * 0.32, Math.min(W, H) * 0.12, Math.min(1, (stateT - 0.3) * 3));
    } else if (state === 'win' && stateT < 1.6) {
      bigText('HO HO HO!', H * 0.32, Math.min(W, H) * 0.12, Math.min(1, stateT * 3));
    }
  }
  function bigText(txt, y, size, alpha) {
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.font = '900 ' + Math.round(size) + 'px Georgia, "Times New Roman", serif';
    const tw = ctx.measureText(txt).width;
    if (tw > W * 0.88) {
      size *= (W * 0.88) / tw;
      ctx.font = '900 ' + Math.round(size) + 'px Georgia, "Times New Roman", serif';
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(4, size * 0.1);
    ctx.strokeStyle = '#7a0716';
    ctx.strokeText(txt, W / 2, y);
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(txt, W / 2, y);
    ctx.restore();
  }

  function render() {
    const camZ = Math.max(0, pz - playerZ);
    const base = findSegment(camZ);
    const basePct = (camZ % SEG_LEN) / SEG_LEN;
    const pSeg = findSegment(pz);
    const pPct = (pz % SEG_LEN) / SEG_LEN;
    const playerY = lerp(pSeg.p1.world.y, pSeg.p2.world.y, pPct);
    const camY = playerY + camH;

    ctx.save();
    if (shake > 0) ctx.translate(rand(-1, 1) * shake * 8, rand(-1, 1) * shake * 6);

    drawBackground();

    const count = Math.min(DRAW_DIST, segments.length - base.index);
    let x = 0, dx = -(base.curve * basePct);
    for (let i = 0; i < count; i++) {
      const s = segments[base.index + i];
      s.x1 = x; s.x2 = x + dx;
      x += dx; dx += s.curve;
    }
    const xp = pSeg.index < base.index + count ? lerp(pSeg.x1, pSeg.x2, pPct) : 0;
    const camX = playerX * ROAD_W;
    let maxy = H;
    for (let i = 0; i < count; i++) {
      const s = segments[base.index + i];
      s.fog = Math.exp(-((i / DRAW_DIST) ** 2) * FOG_DENSITY);
      s.clip = maxy;
      project(s.p1, s.x1 - xp - camX, camY, camZ);
      project(s.p2, s.x2 - xp - camX, camY, camZ);
      if (s.p1.camera.z <= CAM_DEPTH || s.p2.screen.y >= s.p1.screen.y || s.p2.screen.y >= maxy) continue;
      renderSegment(s);
      maxy = s.p2.screen.y;
    }

    // actors (reindeer + sleigh) sorted into segments for correct depth
    const actors = new Map();
    const addActor = (idx, fn) => { let a = actors.get(idx); if (!a) { a = []; actors.set(idx, a); } a.push(fn); };
    const leadX = (playerX + vx * 0.3) * ROAD_W;
    for (const d of DEER) {
      d.vis = false;
      const z = pz + d.ahead;
      const s = findSegment(z);
      if (s.index >= base.index + count) continue;
      const pc = (z % SEG_LEN) / SEG_LEN;
      addActor(s.index, () => {
        const sc = lerp(s.p1.screen.scale, s.p2.screen.scale, pc);
        d.sx = lerp(s.p1.screen.x, s.p2.screen.x, pc) + sc * (leadX + d.lat) * S;
        d.sy = lerp(s.p1.screen.y, s.p2.screen.y, pc);
        d.scl = (sc * DEER_H * S) / 100;
        d.vis = d.sy - 60 * d.scl < s.clip;
        drawReindeer(d.sx, d.sy, d.scl, animT + d.phase, d.rudolph, s.clip);
      });
    }
    addActor(pSeg.index, drawPlayer);

    for (let i = count - 1; i >= 0; i--) {
      const s = segments[base.index + i];
      if (s.sprites.length && s.p1.camera.z > SEG_LEN * 0.4) {
        const sc = s.p1.screen.scale;
        const alpha = Math.min(1, s.fog * 1.8);
        for (const sp of s.sprites) {
          const ox = sp.offset === 0 ? -0.5 : sp.offset < 0 ? -1 : 0;
          drawSprite(sp.spr, sc, s.p1.screen.x + sc * sp.offset * ROAD_W * S, s.p1.screen.y, ox, s.clip, alpha);
        }
      }
      const a = actors.get(s.index);
      if (a) for (const fn of a) fn();
    }

    drawParticles();
    drawSnow();
    ctx.restore();
    drawOverlayFx();
  }

  // ---------- HUD & screens ----------
  const hud = $('hud'), hudTime = $('time'), hudSpeed = $('speed'), progFill = $('progress-fill'), progSanta = $('progress-santa');
  const hint = $('touch-hint'), hintL = $('hint-left'), hintR = $('hint-right');
  const screens = { menu: $('menu'), over: $('over'), win: $('win'), paused: $('paused') };
  const btnPause = $('btn-pause'), btnSound = $('btn-sound');
  function showScreen(name) {
    for (const k in screens) screens[k].classList.toggle('hidden', k !== name);
  }
  let lastHud = '';
  function updateHud() {
    if (state === 'menu') return;
    const prog = clamp((pz - startZ) / (finishZ - startZ), 0, 1);
    const txt = fmtTime(raceTime) + '|' + Math.round(speed * 2.2) + '|' + (prog * 100).toFixed(1);
    if (txt === lastHud) return;
    lastHud = txt;
    hudTime.textContent = fmtTime(raceTime);
    hudSpeed.textContent = Math.round(speed * 2.2) + ' km/h';
    progFill.style.width = (prog * 100).toFixed(1) + '%';
    progSanta.style.left = (prog * 100).toFixed(1) + '%';
  }
  const bestTime = () => { const v = parseFloat(store.get('sleighrush.best')); return isFinite(v) ? v : null; };
  function refreshBest() {
    const b = bestTime();
    $('best-menu').textContent = b ? '🏆 Paras aika: ' + fmtTime(b) : '';
  }
  function showOver() {
    overShown = true;
    const prog = clamp((pz - startZ) / (finishZ - startZ), 0, 1);
    $('over-progress').textContent = 'Pääsit ' + Math.round(prog * 100) + ' % matkasta joulukylään.';
    showScreen('over');
    btnPause.classList.add('hidden');
  }
  function showWin() {
    winShown = true;
    const prev = bestTime();
    const isBest = !prev || raceTime < prev;
    if (isBest) store.set('sleighrush.best', raceTime.toFixed(2));
    $('win-time').textContent = 'Aika: ' + fmtTime(raceTime);
    $('win-best').textContent = isBest ? (prev ? '🏆 Uusi ennätys!' : '🏆 Ensimmäinen toimitus! Pystytkö nopeampaan?') : '🏆 Paras aika: ' + fmtTime(prev);
    showScreen('win');
    btnPause.classList.add('hidden');
  }
  function startRun() {
    Snd.init();
    resetRun();
    setState('countdown');
    countdown = 3;
    lastCount = 0;
    showScreen(null);
    hud.classList.remove('hidden');
    hint.classList.toggle('hidden', AUTOPILOT);
    btnPause.classList.remove('hidden');
    pointers.clear();
  }
  function toMenu() {
    Snd.stopMusic();
    resetRun();
    speed = 30;
    setState('menu');
    hud.classList.add('hidden');
    hint.classList.add('hidden');
    btnPause.classList.add('hidden');
    refreshBest();
    showScreen('menu');
  }
  function pause() {
    if (state !== 'play' && state !== 'countdown') return;
    pausedFrom = state;
    state = 'paused';
    Snd.suspend();
    showScreen('paused');
  }
  function resume() {
    if (state !== 'paused') return;
    state = pausedFrom;
    Snd.resume();
    showScreen(null);
    pointers.clear();
  }

  $('btn-start').addEventListener('click', startRun);
  $('btn-retry').addEventListener('click', startRun);
  $('btn-again').addEventListener('click', startRun);
  $('btn-menu-1').addEventListener('click', toMenu);
  $('btn-menu-2').addEventListener('click', toMenu);
  $('btn-resume').addEventListener('click', resume);
  $('btn-quit').addEventListener('click', toMenu);
  btnPause.addEventListener('click', pause);
  btnSound.addEventListener('click', () => {
    Snd.init();
    Snd.setMuted(!Snd.muted);
    btnSound.textContent = Snd.muted ? '🔇' : '🔊';
    store.set('sleighrush.muted', Snd.muted ? '1' : '0');
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  // ---------- input ----------
  const sideOf = (e) => (e.clientX < W / 2 ? -1 : 1);
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    pointers.set(e.pointerId, sideOf(e));
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  canvas.addEventListener('pointermove', (e) => { if (pointers.has(e.pointerId)) pointers.set(e.pointerId, sideOf(e)); });
  const endPtr = (e) => { pointers.delete(e.pointerId); };
  canvas.addEventListener('pointerup', endPtr);
  canvas.addEventListener('pointercancel', endPtr);
  canvas.addEventListener('lostpointercapture', endPtr);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = true;
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = true;
    else if (e.key === ' ' || e.key === 'Enter') {
      if (state === 'menu' || (state === 'crash' && overShown) || (state === 'win' && winShown)) startRun();
    } else if (e.key === 'Escape' || e.key === 'p') { if (state === 'paused') resume(); else pause(); }
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = false;
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
  });

  // ---------- sound (Web Audio, all synthesized) ----------
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  // "Jingle Bells" chorus (James Lord Pierpont, 1857 — public domain)
  const MEL_A = [[76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2], [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4],
    [77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5]];
  const MEL_B1 = [[76, 1], [74, 1], [74, 1], [76, 1], [74, 2], [79, 2]];
  const MEL_B2 = [[79, 1], [79, 1], [77, 1], [74, 1], [72, 4]];
  const MELODY = [...MEL_A, ...MEL_B1, ...MEL_A, ...MEL_B2];
  const BASS = [48, 48, 48, 48, 41, 48, 50, 43, 48, 48, 48, 48, 41, 48, 43, 48];
  const MEL_MAP = {};
  (() => { let b = 0; for (const [m, d] of MELODY) { MEL_MAP[Math.round(b * 2)] = { m, d }; b += d; } })();
  const BEAT = 60 / 168;

  const Snd = {
    ctx: null, master: null, music: null, sfx: null, noise: null, muted: store.get('sleighrush.muted') === '1',
    timer: null, nextTime: 0, eighth: 0, playing: false,
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.9;
        this.master.connect(this.ctx.destination);
        this.music = this.ctx.createGain(); this.music.gain.value = 0.45; this.music.connect(this.master);
        this.sfx = this.ctx.createGain(); this.sfx.gain.value = 0.8; this.sfx.connect(this.master);
        const len = this.ctx.sampleRate;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) { this.ctx = null; }
    },
    setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.9; },
    suspend() { if (this.ctx) this.ctx.suspend(); },
    resume() { if (this.ctx) this.ctx.resume(); },
    tone(freq, start, dur, type, vol, dest, attack = 0.01) {
      const c = this.ctx;
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(vol, start + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(g); g.connect(dest || this.sfx);
      o.start(start); o.stop(start + dur + 0.05);
      return o;
    },
    bell(start, vol) {
      const base = 2400 + Math.random() * 500;
      [1, 2.76, 5.4].forEach((p, i) => this.tone(base * p, start, 0.22 / (i + 1) + 0.05, 'sine', vol / (i + 1), this.music, 0.002));
    },
    shaker(start, vol) {
      const c = this.ctx;
      const s = c.createBufferSource(); s.buffer = this.noise;
      const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(vol, start + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.09);
      s.connect(f); f.connect(g); g.connect(this.music);
      s.start(start, Math.random() * 0.5); s.stop(start + 0.12);
    },
    startMusic() {
      if (!this.ctx) return;
      this.stopMusic();
      this.playing = true;
      this.eighth = 0;
      this.nextTime = this.ctx.currentTime + 0.05;
      this.timer = setInterval(() => this.schedule(), 50);
      this.schedule();
    },
    stopMusic() { this.playing = false; if (this.timer) clearInterval(this.timer); this.timer = null; },
    schedule() {
      if (!this.ctx || !this.playing) return;
      const ahead = this.ctx.currentTime + 0.3;
      while (this.nextTime < ahead) {
        const e = this.eighth % 128;
        const T = this.nextTime;
        const n = MEL_MAP[e];
        if (n) {
          this.tone(mtof(n.m), T, n.d * BEAT * 0.95, 'triangle', 0.2, this.music);
          this.tone(mtof(n.m + 12), T, n.d * BEAT * 0.5, 'sine', 0.05, this.music);
        }
        const root = BASS[Math.floor(e / 8)];
        if (e % 8 === 0) this.tone(mtof(root - 12), T, BEAT * 1.8, 'triangle', 0.28, this.music);
        if (e % 8 === 4) this.tone(mtof(root - 5), T, BEAT * 1.8, 'triangle', 0.22, this.music);
        if (e % 2 === 0) this.bell(T, 0.035);
        this.shaker(T, e % 2 ? 0.03 : 0.06);
        this.nextTime += BEAT / 2;
        this.eighth++;
      }
    },
    beep(f, dur) { if (!this.ctx) return; this.tone(f, this.ctx.currentTime, dur, 'square', 0.12); },
    pop() {
      if (!this.ctx || state !== 'win') return;
      const T = this.ctx.currentTime;
      this.tone(rand(500, 900), T, 0.4, 'sine', 0.06);
      this.bell(T + 0.05, 0.05);
    },
    crash() {
      if (!this.ctx) return;
      const T = this.ctx.currentTime, c = this.ctx;
      const s = c.createBufferSource(); s.buffer = this.noise;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
      const g = c.createGain();
      g.gain.setValueAtTime(0.6, T); g.gain.exponentialRampToValueAtTime(0.001, T + 0.5);
      s.connect(f); f.connect(g); g.connect(this.sfx); s.start(T); s.stop(T + 0.6);
      [67, 66, 65].forEach((m, i) => this.tone(mtof(m - 12), T + 0.5 + i * 0.38, 0.36, 'sawtooth', 0.12, this.sfx, 0.03));
      const o = this.tone(mtof(64 - 12), T + 0.5 + 3 * 0.38, 1.1, 'sawtooth', 0.12, this.sfx, 0.03);
      const lfo = c.createOscillator(), lg = c.createGain();
      lfo.frequency.value = 6; lg.gain.value = 6;
      lfo.connect(lg); lg.connect(o.frequency);
      lfo.start(T + 1.6); lfo.stop(T + 2.8);
    },
    win() {
      if (!this.ctx) return;
      const T = this.ctx.currentTime;
      [72, 76, 79, 84].forEach((m, i) => this.tone(mtof(m), T + i * 0.12, 0.5, 'triangle', 0.2));
      [72, 76, 79, 84].forEach((m) => this.tone(mtof(m), T + 0.55, 1.4, 'triangle', 0.12));
      for (let i = 0; i < 10; i++) this.bell(T + i * 0.08, 0.05);
    },
  };
  btnSound.textContent = Snd.muted ? '🔇' : '🔊';

  // ---------- resize & loop ----------
  function resize() {
    const oldPz = pz;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const portrait = H > W * 1.1;
    horizonY = H * (portrait ? 0.42 : 0.42);
    playerScreenY = H * (portrait ? 0.83 : 0.93);
    S = playerScreenY - horizonY;
    const half = portrait ? W * 0.5 : Math.min(W * 0.27, H * 0.62);
    camH = clamp((ROAD_W * S) / half, 900, 3300);
    playerZ = camH * CAM_DEPTH;
    pz = oldPz;
    buildBackground();
    initFlakes();
  }

  let last = performance.now(), acc = 0;
  const STEP = 1 / 60;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (state !== 'paused') {
      acc += dt * FAST;
      let n = 0;
      while (acc >= STEP && n < 40) { update(STEP); acc -= STEP; n++; }
    }
    render();
    updateHud();
    requestAnimationFrame(frame);
  }

  // ---------- boot ----------
  SPR = makeSprites();
  buildTrack(SPR);
  resetRun();
  speed = 30;
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));
  refreshBest();
  showScreen('menu');
  if (AUTOPILOT && params.has('autostart')) startRun();
  requestAnimationFrame(frame);

  // debug hook for automated tests
  window.__sleigh = {
    get state() { return state; }, get raceTime() { return raceTime; }, get playerX() { return playerX; },
    get speed() { return speed; }, get maxAbsX() { return maxAbsX; }, get maxSpeed() { return maxSpeed; },
    get progress() { return (pz - startZ) / (finishZ - startZ); },
    segments: () => segments.length, finishIndex: () => finishIndex,
  };
})();
