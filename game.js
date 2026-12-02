/* Santa's Sleigh Rush — a pseudo-3D Christmas sleigh racer (PWA). */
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
    return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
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
  // turbo: tap any time for 5 s of extra speed; on steep downhill curves it breaks the grip
  const BOOST_DUR = 5, BOOST_ADD = 16, BOOST_MAX = 96;
  const SLIP_SLOPE = -0.1, SLIP_CURVE = 2.5;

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
  function fitText(g, txt, x, y, weight, size, maxW) {
    g.font = weight + size + 'px system-ui, -apple-system, sans-serif';
    const tw = g.measureText(txt).width;
    if (tw > maxW) g.font = weight + Math.floor((size * maxW) / tw) + 'px system-ui, -apple-system, sans-serif';
    g.fillText(txt, x, y);
  }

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

    const house = (sign) => sprite(mk(420, 340, (g, w, h) => {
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
      if (sign) {
        g.fillStyle = '#fff3d6';
        g.beginPath(); g.roundRect(132, 96, 156, 42, 8); g.fill();
        g.strokeStyle = '#c8102e'; g.lineWidth = 4; g.stroke();
        g.fillStyle = '#c8102e'; g.textAlign = 'center'; g.textBaseline = 'middle';
        fitText(g, sign, 210, 118, 'bold ', 25, 140);
      }
    }), 3400);
    SPR.houses = [house("SANTA'S WORKSHOP"), house('POST OFFICE'), house('BAKERY'), house(null), house('ELF HOUSE')];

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

    // Finnish road signs
    const post = (g, x, y0, y1) => { g.fillStyle = '#4a5160'; g.fillRect(x - 4, y0, 8, y1 - y0); };
    const snowTop = (g, x0, x1, y) => {
      g.fillStyle = '#f4f9ff';
      g.beginPath(); g.moveTo(x0, y + 5);
      const n = 6, step = (x1 - x0) / n;
      for (let i = 0; i <= n; i++) { const x = x0 + i * step; g.quadraticCurveTo(x - step / 2, y - 10 - (i % 2) * 4, x, y); }
      g.lineTo(x1, y + 5); g.closePath(); g.fill();
    };
    const warnSign = (icon, plate) => sprite(mk(180, 270, (g, w, h) => {
      g.fillStyle = 'rgba(40,60,110,0.25)'; ell(g, 90, h - 4, 22, 4);
      post(g, 90, 140, h - 2);
      g.lineJoin = 'round';
      g.fillStyle = '#d6102b'; g.strokeStyle = '#d6102b'; g.lineWidth = 12;
      g.beginPath(); g.moveTo(90, 16); g.lineTo(166, 148); g.lineTo(14, 148); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#ffd200';
      g.beginPath(); g.moveTo(90, 42); g.lineTo(145, 138); g.lineTo(35, 138); g.closePath(); g.fill();
      g.save(); g.translate(88, 112); g.fillStyle = '#111'; g.strokeStyle = '#111'; icon(g); g.restore();
      g.fillStyle = '#ffd200'; g.fillRect(24, 162, 132, 40);
      g.strokeStyle = '#111'; g.lineWidth = 4; g.strokeRect(24, 162, 132, 40);
      g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
      fitText(g, plate, 90, 183, 'bold ', 24, 118);
      g.fillStyle = '#f4f9ff'; ell(g, 90, 13, 15, 6);
    }), 1300);
    const bearIcon = (g) => {
      ell(g, -4, 2, 24, 12); ell(g, 6, -7, 12, 8); ell(g, 22, -6, 9, 7); ell(g, 30, -3, 5, 4); circ(g, 18, -13, 3.5);
      g.fillRect(-24, 6, 8, 16); g.fillRect(-13, 8, 7, 14); g.fillRect(6, 8, 7, 14); g.fillRect(15, 6, 8, 16);
    };
    const deerIcon = (g) => {
      ell(g, -6, 4, 21, 9);
      g.fillRect(-23, 8, 4, 16); g.fillRect(-14, 9, 4, 15); g.fillRect(2, 9, 4, 15); g.fillRect(9, 8, 4, 16);
      g.save(); g.translate(13, -2); g.rotate(-0.55); g.fillRect(-3, -15, 7, 17); g.restore();
      ell(g, 24, -15, 8, 4.5, 0.35);
      g.lineWidth = 2.6; g.lineCap = 'round';
      g.beginPath();
      g.moveTo(20, -19); g.lineTo(14, -32); g.lineTo(6, -36); g.moveTo(15, -29); g.lineTo(21, -36);
      g.moveTo(23, -19); g.lineTo(27, -33); g.lineTo(34, -36);
      g.stroke();
    };
    SPR.bearWarn = warnSign(bearIcon, 'BEARS');
    SPR.deerWarn = warnSign(deerIcon, 'REINDEER');
    const blueSign = (l1, l2, ended) => sprite(mk(280, 250, (g, w, h) => {
      g.fillStyle = 'rgba(40,60,110,0.25)'; ell(g, w / 2, h - 4, 80, 6);
      post(g, 70, 120, h - 2); post(g, 210, 120, h - 2);
      g.fillStyle = '#0a5cb8'; g.beginPath(); g.roundRect(8, 18, 264, 116, 12); g.fill();
      g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.beginPath(); g.roundRect(17, 27, 246, 98, 8); g.stroke();
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      fitText(g, l1, w / 2, l2 ? 60 : 77, 'bold ', l2 ? 38 : 40, 220);
      if (l2) fitText(g, l2, w / 2, 102, 'bold ', 32, 220);
      if (ended) { g.strokeStyle = '#d6102b'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(32, 116); g.lineTo(248, 36); g.stroke(); }
      snowTop(g, 8, 272, 20);
    }), 1700);
    SPR.km3 = blueSign('Christmas Village', '3 km');
    SPR.km2 = blueSign('Christmas Village', '2 km');
    SPR.km1 = blueSign('Christmas Village', '1 km');
    SPR.korvatunturi = blueSign('Korvatunturi', null, true);
    SPR.townSign = blueSign('CHRISTMAS VILLAGE');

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
    SPR.bannerStart = banner('GO, SANTA, GO!', 'Deliver every present to the Christmas village');
    SPR.bannerFinish = banner('MERRY CHRISTMAS!', 'Christmas Village');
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
    // extension (~20 s): climb, bumps, sharp flat curves, then two more downhill curves
    straight(30);
    addRoad(40, 60, 40, C.M, HL.L);
    for (let i = 0; i < 3; i++) addRoad(15, 15, 15, 0, i % 2 ? -6 : 7);
    addRoad(30, 40, 30, -C.H, 0);
    addRoad(30, 40, 30, C.H, 0);
    addRoad(60, 60, 60, 0, HL.M);
    addRoad(40, 60, 60, C.M, -HL.M);
    addRoad(40, 40, 40, -C.M, -HL.L);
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
        if (n % 24 === 0) put(n, SPR.houses[(n / 12) % SPR.houses.length], -(1.75 + srand() * 0.5));
        if (n % 24 === 12) put(n, SPR.houses[(n / 12) % SPR.houses.length], 1.75 + srand() * 0.5);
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
    put(62, SPR.korvatunturi, 1.35);
    for (const [k, spr] of [[0.25, SPR.km3], [0.5, SPR.km2], [0.75, SPR.km1]]) put(Math.round(START_INDEX + (finishIndex - START_INDEX) * k), spr, 1.35);
    put(villageStart - 14, SPR.townSign, 1.35); put(villageStart - 14, SPR.townSign, -1.35);
    for (const e of EVENTS_DEF) if (e.type.startsWith('bear')) { put(e.n - 50, SPR.bearWarn, 1.3); put(e.n - 50, SPR.bearWarn, -1.3); }
    for (const n of [150, 980, 1420, 2060]) put(n, SPR.deerWarn, n % 20 ? -1.3 : 1.3);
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
      g.lineTo(w, h * (0.5 - periodic(w, w, terms)));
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
      g.lineTo(w, h * (0.48 - periodic(w, w, terms)));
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
  // distractions: bears from the forest, a snowball and a snowy owl flying at the camera
  const BEAR_H = 2600;
  const EVENTS_DEF = [
    { n: 330, type: 'bearSide', side: 1 },
    { n: 760, type: 'snowball' },
    { n: 1080, type: 'bearCross', side: -1 },
    { n: 1500, type: 'owl', side: 1 },
    { n: 1820, type: 'snowball' },
    { n: 2240, type: 'bearSide', side: -1 },
  ];
  let events = [], flyers = [], splats = [];
  // The ambush: near the goal a bear charges out and shoves the sleigh off the road.
  // Always on the first run that gets that far, then on about half of the runs.
  const AMBUSH_KEY = 'sleighrush.ambushSeen';
  const ambush = { planned: false, phase: 'wait', z: 0, x: 0, side: 1, tt: 0 };
  function planAmbush() {
    const force = params.get('ambush');
    ambush.planned = force !== null ? force === '1' : !store.get(AMBUSH_KEY) || Math.random() < 0.5;
    ambush.phase = 'wait'; ambush.tt = 0;
  }
  function resetEvents() {
    events = EVENTS_DEF.map((e) => ({ ...e, phase: 'wait', x: 0, tt: 0 }));
    flyers = []; splats = [];
  }
  let spawnPending = false, dScreenX = 0, maxAbsX = 0, maxSpeed = 0;
  let boostT = 0, slipping = false, crashCause = 'edge';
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
    ambush.phase = 'wait';
    resetEvents();
    pz = startZ; speed = 0; playerX = 0; vx = 0; lean = 0; raceTime = 0;
    presentsOn = true; particles = []; fireworks = []; overShown = false; winShown = false;
    danger = 0; shake = 0; maxAbsX = 0; maxSpeed = 0;
    boostT = 0; slipping = false; crashCause = 'edge';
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
      const boosting = boostT > 0;
      if (boosting) boostT = Math.max(0, boostT - dt);
      const cruise = 40 + prog * 10 + (boosting ? BOOST_ADD : 0);
      let accel = stateT < 1.5 ? 30 : 0; // initial push-off
      if (boosting && speed < cruise) accel += 28;
      speed += (accel - slope * GRAV - (speed - cruise) * DRAG) * dt;
      speed = clamp(speed, stateT < 1.5 ? 0 : MIN_SPEED, boosting ? BOOST_MAX : MAX_SPEED);
      input = AUTOPILOT ? autoSteer() : steerInput();
      // turbo on a steep downhill curve: the runners lose their grip on the ice
      if (!slipping && boosting && slope < SLIP_SLOPE && Math.abs(seg.curve) > SLIP_CURVE) {
        slipping = true;
        Snd.skid();
        shake = Math.max(shake, 0.6);
      }
      if (slipping) input *= 0.2;
      if (ambush.phase === 'push') { input = 0; steerInput(); }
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
    const drift = seg.curve * CENT * sp * sp * (slipping ? 3 : 1);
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
    updateEvents(dt);
    updateAmbush(dt);
  }

  function setState(s) { state = s; stateT = 0; }

  function tryBoost() {
    if (state !== 'play') return;
    boostT = BOOST_DUR;
    Snd.boost();
  }
  function crash() {
    crashCause = ambush.phase === 'push' ? 'bear' : slipping ? 'slip' : 'edge';
    boostT = 0;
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
    if (boostT > 0 && state === 'play') {
      // speed streaks
      const n = 26, cx = W / 2, cy = horizonY;
      const fade = Math.min(1, boostT / 0.6);
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.sin(i * 7.3) * 0.2;
        const ph = (t * 2.6 + i * 0.37) % 1;
        const r0 = Math.max(W, H) * (0.3 + ph * 0.55);
        const r1 = r0 + Math.max(W, H) * (0.08 + ph * 0.12);
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.35 * ph * fade).toFixed(3) + ')';
        ctx.lineWidth = 1.5 + ph * 3;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0 * 0.8);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 0.8);
        ctx.stroke();
      }
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.max(W, H) * 0.8);
      g.addColorStop(0, 'rgba(255,200,60,0)');
      g.addColorStop(1, 'rgba(255,200,60,' + (0.22 * fade).toFixed(3) + ')');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    if (slipping && state === 'play') bigText('SLIDING!', H * 0.3, Math.min(W, H) * 0.12, 1);
    if (danger > 0) {
      const pulse = 0.6 + 0.4 * Math.sin(t * 14);
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      g.addColorStop(0, 'rgba(255,0,30,0)');
      g.addColorStop(1, 'rgba(255,0,30,' + (danger * 0.55 * pulse).toFixed(3) + ')');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      if (danger > 0.35) bigText('CAREFUL!', H * 0.3, Math.min(W, H) * 0.08, danger);
    }
    if (state === 'countdown') {
      const c = Math.ceil(countdown);
      const frac = countdown - Math.floor(countdown);
      bigText(String(Math.max(1, c)), H * 0.4, Math.min(W, H) * (0.18 + frac * 0.08), 1);
    } else if (state === 'play' && stateT < 0.8) {
      bigText('GO!', H * 0.4, Math.min(W, H) * 0.2, 1 - stateT / 0.8);
    } else if (state === 'crash' && stateT > 0.3) {
      bigText(ambush.phase === 'stand' ? 'BEAR!' : 'OH NO!', H * 0.32, Math.min(W, H) * 0.12, Math.min(1, (stateT - 0.3) * 3));
    } else if (state === 'win' && stateT < 1.6) {
      bigText(W < H ? 'You just saved\nChristmas!' : 'You just saved Christmas!', H * 0.32, Math.min(W, H) * 0.12, Math.min(1, stateT * 3));
    }
  }
  function bigText(txt, y, size, alpha) {
    const lines = txt.split('\n');
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.font = '900 ' + Math.round(size) + 'px Georgia, "Times New Roman", serif';
    const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (tw > W * 0.88) {
      size *= (W * 0.88) / tw;
      ctx.font = '900 ' + Math.round(size) + 'px Georgia, "Times New Roman", serif';
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(4, size * 0.1);
    ctx.strokeStyle = '#7a0716';
    ctx.fillStyle = '#ffd23f';
    lines.forEach((l, i) => {
      const ly = y + (i - (lines.length - 1) / 2) * size * 1.1;
      ctx.strokeText(l, W / 2, ly);
      ctx.fillText(l, W / 2, ly);
    });
    ctx.restore();
  }

  function updateAmbush(dt) {
    const a = ambush;
    const ambushZ = (villageStart - 22) * SEG_LEN;
    if (a.phase === 'wait') {
      if (state !== 'play' || !a.planned || pz < ambushZ - 55 * SEG_LEN) return;
      a.phase = 'run'; a.tt = 0;
      a.side = Math.random() < 0.5 ? -1 : 1;
      a.x = a.side * 4.5; a.z = ambushZ;
      store.set(AMBUSH_KEY, '1');
      Snd.growl();
      return;
    }
    a.tt += dt;
    if (a.phase === 'run') {
      const target = playerX + a.side * 0.42;
      const timeLeft = Math.max(0.03, (a.z - pz) / Math.max(1, speed * SEG_LEN));
      a.x += (target - a.x) * Math.min(1, dt / timeLeft);
      if (pz >= a.z - SEG_LEN * 0.5) {
        a.phase = 'push'; a.tt = 0;
        vx = -a.side * 3.6;
        shake = 1;
        Snd.growl(); Snd.splat();
      }
    } else if (a.phase === 'push') {
      if (state === 'play') { a.z = pz + SEG_LEN * 0.4; a.x = playerX + a.side * 0.42; }
      else a.phase = 'stand';
    }
  }

  function updateEvents(dt) {
    for (const e of events) {
      const dist = e.n * SEG_LEN - pz;
      if (e.phase === 'wait') {
        if (state !== 'play') continue;
        if (e.type === 'bearSide' && dist < 62 * SEG_LEN) { e.phase = 'run'; e.x = e.side * 4.2; e.tt = 0; }
        else if (e.type === 'bearCross' && dist < 78 * SEG_LEN) { e.phase = 'run'; e.x = e.side * 3.2; e.tt = 0; Snd.growl(); }
        else if ((e.type === 'snowball' || e.type === 'owl') && dist < 0) { e.phase = 'done'; launchFlyer(e); }
        continue;
      }
      if (e.phase === 'done') continue;
      e.tt += dt;
      if (e.type === 'bearSide' && e.phase === 'run') {
        e.x -= e.side * 3.6 * dt;
        if (Math.abs(e.x) <= 1.38) { e.x = e.side * 1.38; e.phase = 'rear'; e.tt = 0; Snd.growl(); }
      } else if (e.type === 'bearCross') {
        e.x -= e.side * 5.6 * dt;
        if (Math.sign(e.x) === -e.side && Math.abs(e.x) > 5) e.phase = 'done';
      }
      if (dist < -40 * SEG_LEN) e.phase = 'done';
    }
    for (let i = flyers.length - 1; i >= 0; i--) {
      const f = flyers[i];
      f.t += dt;
      if (f.t >= f.dur) {
        if (f.type === 'snowball') makeSplat(f.x1, f.y1);
        flyers.splice(i, 1);
      }
    }
    for (let i = splats.length - 1; i >= 0; i--) { splats[i].t += dt; if (splats[i].t > splats[i].life) splats.splice(i, 1); }
  }
  function launchFlyer(e) {
    if (e.type === 'snowball') {
      const side = Math.random() < 0.5 ? -1 : 1;
      flyers.push({
        type: 'snowball', t: 0, dur: 0.9,
        x0: W / 2 + side * W * 0.42, y0: horizonY + S * 0.1,
        x1: W * rand(0.32, 0.68), y1: lerp(horizonY, playerScreenY, rand(0.05, 0.4)),
      });
      Snd.whoosh(0.85);
    } else {
      flyers.push({ type: 'owl', t: 0, dur: 1.9, side: e.side });
      Snd.hoot();
    }
  }
  function makeSplat(x, y) {
    const R = Math.min(W, H) * rand(0.3, 0.38);
    const blobs = [], drips = [];
    for (let i = 0; i < 16; i++) {
      const a = rand(0, Math.PI * 2), d = R * rand(0.35, 0.85);
      blobs.push({ x: Math.cos(a) * d, y: Math.sin(a) * d * 0.85, r: R * rand(0.1, 0.26) });
    }
    for (let i = 0; i < 6; i++) drips.push({ x: rand(-0.55, 0.55) * R, w: R * rand(0.07, 0.13), sp: R * rand(0.08, 0.25), y0: R * rand(0.25, 0.5) });
    splats.push({ x, y, R, blobs, drips, t: 0, life: 2.9 });
    shake = Math.max(shake, 0.5);
    Snd.splat();
  }

  function drawBear(x, y, s, pose, dir, tt) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(30,50,110,0.28)';
    ctx.beginPath(); ctx.ellipse(0, 0, 42 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
    if (pose === 'run') {
      ctx.scale(s * dir, s);
      const ph = tt * 15;
      const bob = Math.sin(ph * 2) * 2;
      ctx.lineCap = 'round';
      const leg = (lx, a, col, wdt) => {
        ctx.strokeStyle = col; ctx.lineWidth = wdt;
        ctx.beginPath(); ctx.moveTo(lx, -30 + bob); ctx.lineTo(lx + Math.sin(a) * 18, -3 - Math.max(0, Math.cos(a)) * 6); ctx.stroke();
      };
      leg(-20, ph + 2.6, '#3a2312', 10); leg(20, ph + 0.8, '#3a2312', 10);
      ctx.fillStyle = '#5a3a22';
      ctx.beginPath(); ctx.ellipse(0, -38 + bob, 36, 20, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(14, -50 + bob, 17, 11, 0, 0, Math.PI * 2); ctx.fill();
      leg(-24, ph, '#4a2e19', 11); leg(18, ph + 3.6, '#4a2e19', 11);
      ctx.fillStyle = '#5a3a22';
      ctx.beginPath(); ctx.ellipse(40, -44 + bob, 14, 11, 0.15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8a6a4a';
      ctx.beginPath(); ctx.ellipse(52, -40 + bob, 8, 6, 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5a3a22';
      ctx.beginPath(); ctx.arc(34, -55 + bob, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(58, -41 + bob, 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(44, -47 + bob, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f4f9ff';
      ctx.beginPath(); ctx.ellipse(4, -56 + bob, 18, 4, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.scale(s, s);
      const sway = Math.sin(tt * 5) * 0.12;
      const roar = 0.5 + 0.5 * Math.abs(Math.sin(tt * 7));
      ctx.fillStyle = '#4a2e19';
      ctx.beginPath(); ctx.ellipse(-14, -12, 10, 14, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(14, -12, 10, 14, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#4a2e19'; ctx.lineWidth = 12; ctx.lineCap = 'round';
      for (const sd of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(sd * 18, -62);
        ctx.lineTo(sd * (36 + Math.sin(tt * 6 + sd) * 4), -88 + Math.cos(tt * 6) * 3); ctx.stroke();
      }
      ctx.strokeStyle = '#f2eadb'; ctx.lineWidth = 2;
      for (const sd of [-1, 1]) for (let k = -1; k <= 1; k++) {
        const cx = sd * (36 + Math.sin(tt * 6 + sd) * 4) + k * 3, cy = -94 + Math.cos(tt * 6) * 3;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + k * 2, cy - 6); ctx.stroke();
      }
      ctx.rotate(sway);
      ctx.fillStyle = '#5a3a22';
      ctx.beginPath(); ctx.ellipse(0, -46, 26, 34, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7a5537';
      ctx.beginPath(); ctx.ellipse(0, -40, 15, 22, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5a3a22';
      ctx.beginPath(); ctx.arc(-13, -100, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(13, -100, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(0, -86, 17, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#3a2312';
      ctx.beginPath(); ctx.arc(-13, -100, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(13, -100, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#9a7a58';
      ctx.beginPath(); ctx.ellipse(0, -79, 10, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#5c0d14';
      ctx.beginPath(); ctx.ellipse(0, -74, 6, 3 + roar * 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-4, -76 - roar * 2.5, 2, 3); ctx.fillRect(2, -76 - roar * 2.5, 2, 3);
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.ellipse(0, -84, 4, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(-7, -92, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(7, -92, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f4f9ff';
      ctx.beginPath(); ctx.ellipse(0, -102, 14, 3.5, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawOwl(x, y, s, ph) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    const flap = Math.sin(ph);
    for (const sd of [-1, 1]) {
      ctx.save();
      ctx.translate(sd * 20, -12);
      ctx.rotate(-sd * (0.25 + flap * 0.6));
      ctx.fillStyle = '#eef1f6';
      ctx.beginPath(); ctx.ellipse(sd * 62, 0, 64, 22, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d5dbe6';
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.ellipse(sd * (98 + i * 6), 8 + i * 4, 20, 8, sd * 0.3, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#8f98aa';
      for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.ellipse(sd * (28 + i * 12), 2 + (i % 2) * 7, 4, 2.4, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    ctx.fillStyle = '#f7f8fb';
    ctx.beginPath(); ctx.ellipse(0, 4, 30, 44, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9aa3b5';
    for (let i = 0; i < 9; i++) { ctx.beginPath(); ctx.ellipse(-15 + (i % 3) * 15, -2 + Math.floor(i / 3) * 14, 3.5, 2, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#f7f8fb';
    ctx.beginPath(); ctx.arc(0, -36, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e6eaf2';
    ctx.beginPath(); ctx.ellipse(-11, -36, 13, 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(11, -36, 13, 12, 0, 0, Math.PI * 2); ctx.fill();
    for (const sd of [-1, 1]) {
      ctx.fillStyle = '#ffcf1f'; ctx.beginPath(); ctx.arc(sd * 11, -37, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(sd * 11, -37, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sd * 11 - 2, -39, 1.8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#2b2b33';
    ctx.beginPath(); ctx.moveTo(-4, -30); ctx.lineTo(4, -30); ctx.lineTo(0, -21); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#2b2b33'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    for (const sd of [-1, 1]) for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(sd * 10 + k * 3, 44); ctx.lineTo(sd * 10 + k * 4, 52); ctx.stroke(); }
    ctx.restore();
  }

  function drawFlyers() {
    const m = Math.min(W, H);
    for (const f of flyers) {
      const p = clamp(f.t / f.dur, 0, 1);
      if (f.type === 'snowball') {
        const k = 1 / (1 - 0.95 * p);
        const g = (k - 1) / 19;
        const x = lerp(f.x0, f.x1, g);
        const y = lerp(f.y0, f.y1, g) - Math.sin(p * Math.PI) * H * 0.06;
        const r = m * 0.011 * k;
        const gr = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
        gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#b9cdec');
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        for (let i = 1; i < 4; i++) ctx.fillRect(x + (f.x0 - x) * 0.06 * i - 1, y + (f.y0 - y) * 0.06 * i - 1, 2.5, 2.5);
      } else {
        const k = 1 / (1 - 0.9 * p);
        const g = (k - 1) / 9;
        const size = m * 0.035 * k;
        const x = lerp(W * (0.5 + f.side * 0.3), W * (0.5 - f.side * 0.08), g);
        const y = lerp(horizonY * 0.75, -size * 0.25, Math.pow(g, 0.85));
        drawOwl(x, y, size / 100, f.t * 13);
      }
    }
  }

  function drawSplats() {
    for (const sp of splats) {
      const a = sp.t < 1.3 ? 1 : Math.max(0, 1 - (sp.t - 1.3) / 1.6);
      ctx.save();
      ctx.globalAlpha = a * 0.97;
      ctx.translate(sp.x, sp.y + sp.t * sp.R * 0.05);
      for (const [col, pad] of [['#bfd3ef', 4], ['#f8fbff', 0]]) {
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(0, 0, sp.R * 0.55 + pad, 0, Math.PI * 2); ctx.fill();
        for (const b of sp.blobs) { ctx.beginPath(); ctx.arc(b.x, b.y, b.r + pad, 0, Math.PI * 2); ctx.fill(); }
        for (const d of sp.drips) {
          const len = sp.R * 0.2 + d.sp * sp.t;
          ctx.fillRect(d.x - d.w / 2 - pad, d.y0, d.w + pad * 2, len);
          ctx.beginPath(); ctx.arc(d.x, d.y0 + len, d.w / 2 + pad, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.fillStyle = 'rgba(190,215,245,0.6)';
      for (let i = 0; i < 5; i++) { const b = sp.blobs[i]; ctx.beginPath(); ctx.arc(b.x * 0.6, b.y * 0.6, b.r * 0.3, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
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
    if (ambush.phase !== 'wait') {
      const s = findSegment(ambush.z);
      if (s.index >= base.index && s.index < base.index + count) {
        addActor(s.index, () => {
          if (s.p1.camera.z <= SEG_LEN * 0.3) return;
          const pc = (ambush.z % SEG_LEN) / SEG_LEN;
          const sc = lerp(s.p1.screen.scale, s.p2.screen.scale, pc);
          const bx = lerp(s.p1.screen.x, s.p2.screen.x, pc) + sc * ambush.x * ROAD_W * S;
          const by = lerp(s.p1.screen.y, s.p2.screen.y, pc);
          const clipped = s.clip < by;
          if (clipped) { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip(); }
          drawBear(bx, by, (sc * BEAR_H * 0.85 * S) / 100, ambush.phase === 'run' ? 'run' : 'rear', -ambush.side, ambush.tt + 0.3);
          if (clipped) ctx.restore();
        });
      }
    }
    for (const e of events) {
      if (e.phase !== 'run' && e.phase !== 'rear') continue;
      if (e.n < base.index || e.n >= base.index + count) continue;
      addActor(e.n, () => {
        const s = segments[e.n];
        if (s.p1.camera.z <= SEG_LEN * 0.4) return;
        const sc = s.p1.screen.scale;
        const bx = s.p1.screen.x + sc * e.x * ROAD_W * S;
        const by = s.p1.screen.y;
        const clipped = s.clip < by;
        if (clipped) { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip(); }
        ctx.globalAlpha = Math.min(1, s.fog * 1.8);
        drawBear(bx, by, (sc * BEAR_H * S) / 100, e.phase, -e.side, e.tt);
        ctx.globalAlpha = 1;
        if (clipped) ctx.restore();
      });
    }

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
    drawFlyers();
    drawSplats();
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
  const btnBoost = $('btn-boost');
  let lastBoostUi = '';
  function updateBoostUi() {
    const show = state === 'play' || state === 'countdown';
    const p = boostT > 0 ? boostT / BOOST_DUR : 1;
    const key = show + '|' + (boostT > 0) + '|' + p.toFixed(2);
    if (key === lastBoostUi) return;
    lastBoostUi = key;
    btnBoost.classList.toggle('hidden', !show);
    btnBoost.classList.toggle('active', boostT > 0);
    btnBoost.style.setProperty('--p', p.toFixed(3));
  }
  const bestTime = () => { const v = parseFloat(store.get('sleighrush.best')); return isFinite(v) ? v : null; };
  function refreshBest() {
    const b = bestTime();
    const bt = b ? tierFor(b) : null;
    $('best-menu').textContent = b ? '🏆 Your best: ' + fmtTime(b) + (bt ? ' · Tier ' + bt.n + ' ' + bt.title : '') : '';
  }
  function showOver() {
    overShown = true;
    const prog = clamp((pz - startZ) / (finishZ - startZ), 0, 1);
    const byBear = crashCause === 'bear';
    $('over-reason').textContent = byBear
      ? 'A bear charged out of the forest and shoved the sleigh off the road! The presents tumbled into the snow.'
      : crashCause === 'slip'
        ? 'Turbo on in a steep downhill curve: the runners lost their grip and the sleigh flew off the road!'
        : 'The sleigh slid off the icy road and the presents tumbled into the snow.';
    $('over-progress').textContent = byBear
      ? 'So close! The Christmas village was already in sight.'
      : 'You made it ' + Math.round(prog * 100) + '% of the way to the village.';
    showScreen('over');
    btnPause.classList.add('hidden');
  }
  // ---------- award tiers ----------
  // A tier is reached when the time as shown (one decimal) is at or under its limit.
  const TIERS = [
    { n: 1, limit: 63, medal: 'Diamond', icon: '💎', title: 'Legendary Santa Claus',
      line: 'a Legendary Santa Claus, the greatest saviour of Christmas', colors: ['#ffffff', '#bfe9ff', '#4f9fd1', '#2f6f9e'] },
    { n: 2, limit: 65, medal: 'Gold', icon: '🥇', title: 'True Santa Claus',
      line: 'a true Santa Claus and a true saviour of Christmas', colors: ['#fff3a8', '#ffd23f', '#c8891a', '#a8761a'] },
    { n: 3, limit: 67, medal: 'Silver', icon: '🥈', title: 'Head Elf',
      line: "Santa's Head Elf, the one who keeps Christmas running", colors: ['#ffffff', '#d5dbe4', '#8d97a6', '#6f7887'] },
    { n: 4, limit: 69, medal: 'Bronze', icon: '🥉', title: 'Reindeer Whisperer',
      line: 'a Reindeer Whisperer, and the reindeer trust you', colors: ['#ffd9b0', '#d9884a', '#8a4d1f', '#7a4219'] },
    { n: 5, limit: 71, medal: 'Candy Cane', icon: '🍬', title: 'Sleigh Apprentice',
      line: 'a Sleigh Apprentice, with real Santa potential', colors: ['#ffc2ca', '#e3263b', '#8c0a1f', '#6b0a17'] },
  ];
  const fmtLimit = (sec) => fmtTime(sec).replace(/\.0$/, '');
  const shownTime = (t) => Math.round(t * 10) / 10;
  const tierFor = (t) => TIERS.find((x) => shownTime(t) <= x.limit) || null;
  function fillTierList(el, reached) {
    el.textContent = '';
    for (const x of TIERS) {
      const li = document.createElement('li');
      if (reached) li.classList.add(reached.n === x.n ? 'reached' : 'dim');
      const m = document.createElement('span'); m.className = 't-medal'; m.textContent = x.icon;
      const nm = document.createElement('span'); nm.className = 't-name';
      const b = document.createElement('b'); b.textContent = 'Tier ' + x.n + ' · ' + x.title;
      const sm = document.createElement('small'); sm.textContent = x.medal + ' medal';
      nm.append(b, sm);
      const tm = document.createElement('span'); tm.className = 't-time';
      tm.textContent = '≤ ' + fmtLimit(x.limit);
      li.append(m, nm, tm);
      el.append(li);
    }
  }
  function paintMedal(t) {
    const ids = ['medal-s0', 'medal-s1', 'medal-s2'];
    ids.forEach((id, i) => { const e = $(id); if (e) e.setAttribute('stop-color', t.colors[i]); });
    const rim = $('medal-rim'); if (rim) rim.setAttribute('stroke', t.colors[3]);
  }

  const SHARE_URL = 'https://play.google.com/store/apps/details?id=santas.sleigh.rush.android';
  let lastResult = null;
  function shareWhatsApp() {
    if (!lastResult) return;
    const { time, tier } = lastResult;
    const lines = [
      "🎅 I saved Christmas in Santa's Sleigh Rush! 🛷",
      '⏱ Time: ' + fmtTime(time),
    ];
    if (tier) lines.push(tier.icon + ' Tier ' + tier.n + ': ' + tier.title);
    else lines.push('🏅 Next goal: Tier 5 (' + fmtLimit(TIERS[4].limit) + ')');
    lines.push('Can you beat my time?', SHARE_URL);
    const url = 'https://wa.me/?text=' + encodeURIComponent(lines.join('\n'));
    const C = window.Capacitor;
    if (C && C.isNativePlatform && C.isNativePlatform()) {
      // inside the Android app: Capacitor hands external links to WhatsApp / the browser
      window.location.href = url;
    } else {
      const w = window.open(url, '_blank');
      if (w) { try { w.opener = null; } catch (e) { /* ignore */ } } else window.location.href = url;
    }
  }

  const playerName = () => (store.get('sleighrush.name') || '').trim();
  function showWin() {
    winShown = true;
    const name = playerName();
    const tier = tierFor(raceTime);
    lastResult = { time: raceTime, tier };
    $('medal').classList.toggle('hidden', !tier);
    $('win-emoji').classList.toggle('hidden', !!tier);
    if (tier) paintMedal(tier);
    $('win-msg').textContent = name
      ? 'Well done, ' + name + '! Every present made it to the Christmas village.'
      : 'Every present made it to the Christmas village.';
    const badge = $('win-tier');
    badge.classList.toggle('hidden', !tier);
    badge.textContent = tier ? tier.icon + ' Tier ' + tier.n + ': ' + tier.title : '';
    const heroEl = $('win-hero');
    heroEl.classList.remove('hidden');
    heroEl.textContent = '';
    if (tier) {
      heroEl.append((name ? name + ', you are ' : 'You are '));
      const b1 = document.createElement('b'); b1.textContent = tier.line; heroEl.append(b1);
      heroEl.append('! 🎅');
    } else {
      heroEl.append('No award this time. Finish in ');
      const b1 = document.createElement('b'); b1.textContent = fmtLimit(TIERS[4].limit) + ' or faster'; heroEl.append(b1);
      heroEl.append(' to reach Tier 5.');
    }
    fillTierList($('tier-list-win'), tier || { n: 0 });
    const prev = bestTime();
    const isBest = !prev || raceTime < prev;
    if (isBest) store.set('sleighrush.best', raceTime.toFixed(2));
    $('win-time').textContent = 'Time: ' + fmtTime(raceTime);
    $('win-best').textContent = isBest ? (prev ? '🏆 New best time!' : '🏆 First delivery!') : '🏆 Best time: ' + fmtTime(prev);
    showScreen('win');
    btnPause.classList.add('hidden');
  }
  function startRun() {
    const nameInput = $('player-name');
    if (document.activeElement === nameInput) nameInput.blur();
    if (!screens.menu.classList.contains('hidden')) {
      const n = nameInput.value.trim().slice(0, 16);
      store.set('sleighrush.name', n);
    }
    Snd.init();
    resetRun();
    planAmbush();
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
  $('btn-share').addEventListener('click', shareWhatsApp);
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

  // ---------- Android app (Capacitor) integration ----------
  // Hardware back button: pause during a race, resume from pause, back to menu from
  // end screens, and leave the app from the menu. Does nothing in a normal browser.
  (function nativeApp() {
    const C = window.Capacitor;
    if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;
    let App = null;
    try { App = (C.Plugins && C.Plugins.App) || (C.registerPlugin ? C.registerPlugin('App') : null); } catch (e) { App = null; }
    if (!App || !App.addListener) return;
    App.addListener('backButton', () => {
      if (state === 'play' || state === 'countdown') pause();
      else if (state === 'paused') resume();
      else if (state === 'crash' || state === 'win') { if (overShown || winShown) toMenu(); }
      else if (state === 'menu') { if (App.exitApp) App.exitApp(); }
    });
    App.addListener('pause', () => pause());
  })();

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
  $('btn-boost').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); tryBoost(); });
  $('btn-boost').addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => {
    if (e.target && e.target.id === 'player-name') {
      if (e.key === 'Enter') { e.preventDefault(); startRun(); }
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = true;
    else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = true;
    else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W' || e.key === 'Shift') tryBoost();
    else if (e.key === ' ' || e.key === 'Enter') {
      if (state === 'play') tryBoost();
      else if (state === 'menu' || (state === 'crash' && overShown) || (state === 'win' && winShown)) startRun();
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
    boost() {
      if (!this.ctx) return;
      const T = this.ctx.currentTime;
      this.whoosh(0.5);
      const o = this.tone(220, T, 0.6, 'sawtooth', 0.1, this.sfx, 0.02);
      o.frequency.setValueAtTime(220, T);
      o.frequency.exponentialRampToValueAtTime(880, T + 0.45);
      for (let i = 0; i < 4; i++) this.bell(T + 0.05 + i * 0.07, 0.05);
    },
    skid() {
      if (!this.ctx) return;
      const c = this.ctx, T = c.currentTime;
      const n = this.noiseSrc(T, 1.2);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3;
      bp.frequency.setValueAtTime(2200, T); bp.frequency.exponentialRampToValueAtTime(900, T + 1.1);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, T);
      g.gain.linearRampToValueAtTime(0.55, T + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, T + 1.15);
      n.connect(bp); bp.connect(g); g.connect(this.sfx);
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
    noiseSrc(start, dur) {
      const s = this.ctx.createBufferSource();
      s.buffer = this.noise; s.loop = true;
      s.start(start, Math.random() * 0.5); s.stop(start + dur);
      return s;
    },
    growl() {
      if (!this.ctx) return;
      const c = this.ctx, T = c.currentTime;
      const out = c.createGain();
      out.gain.setValueAtTime(0.0001, T);
      out.gain.linearRampToValueAtTime(0.8, T + 0.12);
      out.gain.setValueAtTime(0.8, T + 0.8);
      out.gain.exponentialRampToValueAtTime(0.0001, T + 1.5);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 450; lp.Q.value = 2;
      const am = c.createGain(); am.gain.value = 0.6;
      const lfo = c.createOscillator(); lfo.frequency.value = 23;
      const lg = c.createGain(); lg.gain.value = 0.45;
      lfo.connect(lg); lg.connect(am.gain);
      for (const f of [58, 61.5, 117]) {
        const o = c.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(f * 1.3, T);
        o.frequency.exponentialRampToValueAtTime(f, T + 0.35);
        o.frequency.exponentialRampToValueAtTime(f * 0.82, T + 1.5);
        o.connect(lp); o.start(T); o.stop(T + 1.6);
      }
      const n = this.noiseSrc(T, 1.6);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 320; bp.Q.value = 0.8;
      const ng = c.createGain(); ng.gain.value = 0.6;
      n.connect(bp); bp.connect(ng); ng.connect(lp);
      lp.connect(am); am.connect(out); out.connect(this.sfx);
      lfo.start(T); lfo.stop(T + 1.6);
    },
    whoosh(dur, delay = 0) {
      if (!this.ctx) return;
      const c = this.ctx, T = c.currentTime + delay;
      const n = this.noiseSrc(T, dur + 0.15);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
      bp.frequency.setValueAtTime(300, T); bp.frequency.exponentialRampToValueAtTime(2600, T + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, T);
      g.gain.exponentialRampToValueAtTime(0.5, T + dur * 0.9);
      g.gain.exponentialRampToValueAtTime(0.0001, T + dur + 0.1);
      n.connect(bp); bp.connect(g); g.connect(this.sfx);
    },
    splat() {
      if (!this.ctx) return;
      const c = this.ctx, T = c.currentTime;
      const n = this.noiseSrc(T, 0.4);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2600, T); lp.frequency.exponentialRampToValueAtTime(300, T + 0.3);
      const g = c.createGain();
      g.gain.setValueAtTime(0.9, T); g.gain.exponentialRampToValueAtTime(0.0001, T + 0.35);
      n.connect(lp); lp.connect(g); g.connect(this.sfx);
      const o = this.tone(150, T, 0.25, 'sine', 0.5);
      o.frequency.exponentialRampToValueAtTime(45, T + 0.2);
    },
    hoot() {
      if (!this.ctx) return;
      const T = this.ctx.currentTime;
      [[0, 0.32], [0.45, 0.6]].forEach(([d, len]) => {
        const o = this.tone(440, T + d, len, 'sine', 0.3, this.sfx, 0.06);
        o.frequency.setValueAtTime(440, T + d);
        o.frequency.exponentialRampToValueAtTime(385, T + d + len);
      });
      this.whoosh(0.7, 1.05);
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
    updateBoostUi();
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
  fillTierList($('tier-list-menu'), null);
  $('player-name').value = playerName();
  showScreen('menu');
  if (AUTOPILOT && params.has('autostart')) startRun();
  requestAnimationFrame(frame);

  // debug hook for automated tests
  window.__sleigh = {
    get state() { return state; }, get raceTime() { return raceTime; }, get playerX() { return playerX; },
    get speed() { return speed; }, get maxAbsX() { return maxAbsX; }, get maxSpeed() { return maxSpeed; },
    get progress() { return (pz - startZ) / (finishZ - startZ); },
    get seg() { return Math.floor(pz / SEG_LEN); }, get events() { return events; }, get ambush() { return ambush; }, boost: () => tryBoost(), previewWin: (t) => { raceTime = t; state = 'win'; showWin(); },
    slipZones: () => { const z = []; let cur = null; for (const sg of segments) { const sl = (sg.p2.world.y - sg.p1.world.y) / SEG_LEN; const on = sl < SLIP_SLOPE && Math.abs(sg.curve) > SLIP_CURVE; if (on && !cur) { cur = [sg.index, sg.index]; z.push(cur); } else if (on) cur[1] = sg.index; else cur = null; } return z; }, get boostT() { return boostT; }, get slipping() { return slipping; }, get cause() { return crashCause; },
    segments: () => segments.length, finishIndex: () => finishIndex,
  };
})();
