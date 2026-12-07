'use strict';
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;
function resize() { W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight; }
window.addEventListener('resize', resize);
resize();

const TAU = Math.PI * 2;
const PHYSICS_DT = 1 / 60;

/* =========================================================
   CONFIGURACIÓN AJUSTABLE
   ========================================================= */
const CFG_DEFAULTS = {
  // Llamaradas solares
  flareStrength: 1.0,       // multiplicador global de la llamarada
  flareNear: 1200,          // u × DIST_SCALE, alcance "cercano"
  flareFar: 3500,           // u × DIST_SCALE, alcance "lejano"
  flareDampNear: 0.55,      // amortiguación radial cercana (0-1)
  flareDampFar: 0.12,       // amortiguación radial lejana (0-1)
  flarePushR: 500,          // u × DIST_SCALE, radio del empuje extra
  flarePush: 4,             // magnitud del empuje extra
  flareImpact: 1.4,         // multiplicador extra al absorber un cuerpo
  flareInterval: 6.25,      // segundos entre pulsos aleatorios (media)
  // Pulsos planetarios (al absorber masa)
  moonDamp: 0.35,           // amortiguación de la órbita de las lunas (0-1)
  moonDampMass: 6,          // divisor de masa en el amortiguado
  moonFusion: 0.5,          // fracción del radio del padre para fusionarse
  // Física del espacio
  soft: 20,                 // suavizado de la singularidad gravitatoria
  maxBodies: 240,           // máximo de cuerpos simultáneos
  killDist: 2200,           // u × DIST_SCALE, distancia de borrado
  hillFactor: 3,            // divisor en la esfera de Hill
  // Captura de lunas
  captureRadius: 0.75,      // fracción de la esfera de Hill
  captureSpeed: 1.05,       // factor de recorte de velocidad en captura
  captureTicks: 25,         // ticks consecutivos para capturar
  // Clasificación de cuerpos (umbrales de radio visual en px)
  dwarfMin: 6,               // radio mín. para planeta enano
  planetMin: 11,             // radio mín. para planeta
  // Estabilidad orbital (Parte 1)
  integrator: 'verlet',      // 'verlet' conserva energía; 'euler' clásico
  adaptiveSteps: true,
  maxSubsteps: 8,
  hillInner: 3.0,           // × radio del padre: límite interior blando (zona segura)
  hillOuter: 0.75,          // fracción de la esfera de Hill: límite exterior
  captureEccMax: 0.85,       // excentricidad máxima aceptada en una captura
  densityDrag: 0.02,         // fricción suave en zonas densas (0 = sin fricción)
  densityRadius: 180,        // × DIST_SCALE: radio de vecindario "denso"
  hierMaxDepth: 2,          // 1 = solo lunas; 2 = lunas de luna permitidas
  hierDetachEcc: 0.9,        // excentricidad relativa que fuerza el desprendimiento jerárquico
  // Cámara
  zoomMin: 0.08,
  zoomMax: 4,
  // Escala espacial (requiere reinicio)
  distScale: 30
};

const CFG = { ...CFG_DEFAULTS };
try {
  const saved = localStorage.getItem('orbit-cfg');
  if (saved) Object.assign(CFG, JSON.parse(saved));
} catch (e) {}

function saveCFG() {
  try { localStorage.setItem('orbit-cfg', JSON.stringify(CFG)); } catch (e) {}
}

let DIST_SCALE, G, SPEED_SCALE, KILL_DIST;
function recomputeDerived() {
  DIST_SCALE = CFG.distScale;
  G = 500 * DIST_SCALE * DIST_SCALE;
  SPEED_SCALE = 0.25 * Math.sqrt(DIST_SCALE);
  KILL_DIST = CFG.killDist * DIST_SCALE;
}
recomputeDerived();

/* ---------------- Capas ---------------- */
const layers = { trails: true, arrows: true, predict: true, flare: true, boundary: true };

/* ---------------- Cámara ---------------- */
const cam = { x: 0, y: 0, zoom: 0.095 };
let followTarget = null;

/* ---------------- Estrella ---------------- */
const star = { x: 0, y: 0, mass: 900, radius: 30, isStar: true };

let bodies = [];
let paused = false;
let timeScale = 2;
let mode = 'create';
let selected = null;

/* ---------------- Registro histórico ---------------- */
const TYPE_ICON = {
  'creación': '✨', 'aviso': '🔔', 'fusión': '💥', 'impacto solar': '🔥',
  'pulso planetario': '💫', 'captura de luna': '🌙', 'separación de luna': '🌬️', 'escape': '🚀',
  'nombramiento': '🌟', 'reinicio': '↺', 'inicio': '🪐', 'ajustes': '⚙️'
};
const systemLog = [];
function logEvent(type, title, detail) {
  systemLog.push({ t: new Date().toLocaleTimeString('es-ES'), type, title, detail: detail || '' });
  if (systemLog.length > 400) systemLog.shift();
}

window.addEventListener('error', ev => {
  try { logEvent('aviso', 'Error en la página registrado', String(ev.message || 'desconocido')); } catch (e) {}
});

/* ---------------- Notificaciones ---------------- */
let lastNotify = 0;
function notify(title, sub, icon) {
  const now = performance.now();
  if (now - lastNotify < 1200) return;
  lastNotify = now;
  const wrap = document.getElementById('toastWrap');
  wrap.innerHTML = '';
  const t = document.createElement('div');
  t.className = 'toast';
  const ic = document.createElement('div'); ic.className = 'icon'; ic.textContent = icon || '🔔';
  const txt = document.createElement('div'); txt.className = 'txt';
  const h = document.createElement('h4'); h.textContent = title;
  const p = document.createElement('p'); p.textContent = sub;
  txt.append(h, p);
  const x = document.createElement('button'); x.className = 'x'; x.textContent = '✕';
  x.addEventListener('click', () => t.remove());
  t.append(ic, txt, x);
  wrap.append(t);
  setTimeout(() => { t.style.transition = 'opacity .4s'; t.style.opacity = '0'; }, 6500);
  setTimeout(() => { if (t.parentNode) t.remove(); }, 7000);
}

/* ---------------- Entrada ---------------- */
let mx = 0, my = 0;
let dragging = false;
const ds = { x: 0, y: 0 };
const de = { x: 0, y: 0 };
let panning = false;
const ps = { x: 0, y: 0, cx: 0, cy: 0 };

let newRadius = 6;
const MIN_R = 3, MAX_R = 25;

/* ---------------- Paletas ---------------- */
const PALETTES = [
  { base: '#8d8d89', hi: '#c2c2bb', shadow: '#484846', crater: '#6b6b67' },
  { base: '#98938b', hi: '#c8c2b5', shadow: '#555049', crater: '#787269' },
  { base: '#83868c', hi: '#b2b6bd', shadow: '#43464c', crater: '#63666c' },
  { base: '#9c958a', hi: '#cfc7b8', shadow: '#595247', crater: '#7b7468' },
  { base: '#7f8285', hi: '#aeb2b5', shadow: '#404346', crater: '#5f6265' }
];

function massOf(r) { return (r / 6) * (r / 6); }
function radiusOf(m) { return 6 * Math.sqrt(Math.max(m, 0.04)); }

/* ---------------- Clasificación de cuerpos ---------------- */
function bodyTier(b) {
  if (b.moonOf) return 'moon';
  if (b.radius >= CFG.planetMin) return 'planet';
  if (b.radius >= CFG.dwarfMin) return 'dwarf';
  return 'asteroid';
}
const TIER = {
  asteroid: { label: 'Asteroide',      icon: '☄️', width: 0.7 },
  dwarf:    { label: 'Planeta enano', icon: '🌑', width: 1.15 },
  planet:   { label: 'Planeta',       icon: '🪐', width: 1.9 },
  moon:     { label: 'Luna',           icon: '🌙', width: 0.9 }
};

/* ---------------- Nombres ---------------- */
let asteroidSeq = 0;
const usedNames = new Set();
function properName() {
  let name, guard = 0;
  do { name = PLANET_NAMES[(Math.random() * PLANET_NAMES.length) | 0]; guard++; }
  while (usedNames.has(name) && guard < 40);
  usedNames.add(name);
  return name;
}
function assignName(mass, radius) {
  if (radius < CFG.dwarfMin) { asteroidSeq++; return 'Asteroide ' + asteroidSeq; }
  return properName();
}
// Abreviatura para el esquema visual: Asteroide 7 → Ast. 7
function shortName(b) {
  const m = /^Asteroide\s+(\d+)$/.exec(b.name);
  return m ? 'Ast. ' + m[1] : b.name;
}
const usedMoon = new Set();
function moonName() {
  let name, guard = 0;
  do { name = MOON_NAMES[(Math.random() * MOON_NAMES.length) | 0]; guard++; }
  while (usedMoon.has(name) && guard < 80);
  usedMoon.add(name);
  return name;
}
function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function s2w(sx, sy) { return { x: (sx - W / 2) / cam.zoom + cam.x, y: (sy - H / 2) / cam.zoom + cam.y }; }

/* ---------------- Eventos de ratón ---------------- */
window.addEventListener('mousemove', e => {
  mx = e.clientX; my = e.clientY;
  if (dragging) { de.x = e.clientX; de.y = e.clientY; }
  if (panning) {
    cam.x = ps.cx - (e.clientX - ps.x) / cam.zoom;
    cam.y = ps.cy - (e.clientY - ps.y) / cam.zoom;
  }
});

canvas.addEventListener('mousedown', e => {
  if (e.button === 2) {
    panning = true; followTarget = null;
    ps.x = e.clientX; ps.y = e.clientY; ps.cx = cam.x; ps.cy = cam.y;
    return;
  }
  if (e.button !== 0) return;
  if (mode === 'select') {
    const w = s2w(e.clientX, e.clientY);
    let best = null, bd = Infinity;
    for (const b of bodies) {
      const d = Math.hypot(b.x - w.x, b.y - w.y);
      if (d < b.radius + 9 / cam.zoom && d < bd) { bd = d; best = b; }
    }
    selected = best; followTarget = best;
    if (best) { cam.x = best.x; cam.y = best.y; }
    return;
  }
  if (mode === 'orbital') { createOrbital(); return; }
  dragging = true;
  ds.x = de.x = e.clientX; ds.y = de.y = e.clientY;
});

window.addEventListener('mouseup', e => {
  if (e.button === 2) { panning = false; return; }
  if (e.button === 0 && dragging && mode === 'create') createPlanet();
  dragging = false;
});

canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('mouseleave', () => { dragging = false; panning = false; });

canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (panning) {
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const before = s2w(mx, my);
    cam.zoom = Math.max(CFG.zoomMin, Math.min(CFG.zoomMax, cam.zoom * factor));
    cam.x = before.x - (mx - W / 2) / cam.zoom;
    cam.y = before.y - (my - H / 2) / cam.zoom;
    refreshZoom();
  } else {
    newRadius = Math.max(MIN_R, Math.min(MAX_R, newRadius + (e.deltaY < 0 ? 1 : -1)));
    refreshSize();
  }
}, { passive: false });

/* ---------------- Estadísticas ---------------- */
function newStat() {
  return { n: 0, spAvg: 0, spMax: -Infinity, spMin: Infinity, dAvg: 0, dMax: -Infinity, dMin: Infinity };
}
function trackStat(p) {
  const sp = Math.hypot(p.vx, p.vy);
  const d = Math.hypot(p.x - star.x, p.y - star.y);
  const s = p.stat;
  s.n++;
  s.spAvg = (s.spAvg * (s.n - 1) + sp) / s.n;
  if (sp > s.spMax) s.spMax = sp;
  if (sp < s.spMin) s.spMin = sp;
  s.dAvg = (s.dAvg * (s.n - 1) + d) / s.n;
  if (d > s.dMax) s.dMax = d;
  if (d < s.dMin) s.dMin = d;
}
function trackRevolutions(p) {
  const a0 = Math.atan2(p.y - star.y, p.x - star.x);
  if (p._sa !== undefined) {
    let da = a0 - p._sa;
    if (da > Math.PI) da -= TAU; else if (da < -Math.PI) da += TAU;
    p._saAcc = (p._saAcc || 0) + da;
    if (Math.abs(p._saAcc) >= TAU) {
      p.revStar = (p.revStar || 0) + Math.sign(p._saAcc);
      p._saAcc -= Math.sign(p._saAcc) * TAU;
    }
  }
  p._sa = a0;
  if (p.moonOf) {
    const q = p.moonOf;
    const a1 = Math.atan2(p.y - q.y, p.x - q.x);
    if (p._pa !== undefined) {
      let db = a1 - p._pa;
      if (db > Math.PI) db -= TAU; else if (db < -Math.PI) db += TAU;
      p._paAcc = (p._paAcc || 0) + db;
      if (Math.abs(p._paAcc) >= TAU) {
        p.revParent = (p.revParent || 0) + Math.sign(p._paAcc);
        p._paAcc -= Math.sign(p._paAcc) * TAU;
      }
    }
    p._pa = a1;
  } else { p._pa = undefined; }
}

/* ---------------- Creación ---------------- */
function makePlanet(x, y, vx, vy, mass, pal) {
  const radius = radiusOf(mass);
  return {
    x, y, vx, vy, mass, radius,
    name: assignName(mass, radius),
    pal: pal || PALETTES[(Math.random() * PALETTES.length) | 0],
    seed: Math.random() * 1000,
    rot: Math.random() * TAU, rotV: (Math.random() - 0.5) * 0.02,
    stat: newStat()
  };
}

function createPlanet() {
  const s = s2w(ds.x, ds.y), e = s2w(de.x, de.y);
  const p = makePlanet(s.x, s.y, (e.x - s.x) * SPEED_SCALE, (e.y - s.y) * SPEED_SCALE, massOf(newRadius));
  bodies.push(p);
  const tier = TIER[bodyTier(p)];
  logEvent('creación', p.name + ' creado por el usuario',
    tier.label + ' · masa ' + p.mass.toFixed(1) + ' u · radio ' + p.radius.toFixed(1) + ' px');
  notify(p.name, tier.label + ' · masa ' + p.mass.toFixed(1) + ' u · radio ' + p.radius.toFixed(1) + ' px',
    tier.icon);
}

// Dibujo orbital: velocidad circular automática alrededor del cuerpo dominante más cercano
function circularParent(x, y) {
  let best = star, bestD = Infinity;
  for (const b of bodies) {
    if (b.moonOf || b.isStar) continue;
    const d = Math.hypot(b.x - x, b.y - y);
    const h = hillRadius(b);
    if (d < h * 0.6 && d < bestD) { best = b; bestD = d; }
  }
  return best;
}
function createOrbital() {
  const w = s2w(mx, my);
  const parent = circularParent(w.x, w.y);
  const dx = w.x - parent.x, dy = w.y - parent.y;
  const r = Math.hypot(dx, dy) || 1;
  const vc = Math.sqrt(G * parent.mass / r);
  const tx = -dy / r, ty = dx / r;                 // tangente antihoraria
  const vx = tx * vc + (parent.vx || 0);
  const vy = ty * vc + (parent.vy || 0);
  const p = makePlanet(w.x, w.y, vx, vy, massOf(newRadius));
  bodies.push(p);
  const tier = TIER[bodyTier(p)];
  const around = parent.isStar ? 'la estrella' : 'el planeta ' + parent.name;
  logEvent('creación orbital', p.name + ' en órbita circular alrededor de ' + around,
    tier.label + ' · masa ' + p.mass.toFixed(1) + ' u · radio ' + p.radius.toFixed(1) + ' px · r ' + r.toFixed(0));
  notify(p.name + ' en órbita circular', tier.label + ' · alrededor de ' + around, tier.icon);
}

/* ---------------- Colisiones ---------------- */
function mergeBodies(a, b) {
  const m = a.mass + b.mass;
  const big = a.mass >= b.mass ? a : b;
  const p = makePlanet(big.x, big.y,
    (a.vx * a.mass + b.vx * b.mass) / m,
    (a.vy * a.mass + b.vy * b.mass) / m, m, big.pal);
  p.seed = big.seed; p.rot = big.rot; p.rotV = big.rotV;
  p.name = big.name; p.stat = big.stat || newStat();
  return p;
}

function orbitsAround(parent, child) {
  const dx = child.x - parent.x, dy = child.y - parent.y;
  const d = Math.hypot(dx, dy) || 1;
  const vx = child.vx - (parent.vx || 0), vy = child.vy - (parent.vy || 0);
  const mu = G * parent.mass;
  return (vx * vx + vy * vy) / 2 - mu / d < 0;
}

function hillRadius(parent) {
  const a = Math.hypot(parent.x - star.x, parent.y - star.y) || 1;
  return a * Math.cbrt(parent.mass / (CFG.hillFactor * star.mass));
}

// Excentricidad de la órbita relativa de un cuerpo respecto a su padre
function relativeEcc(child, parent) {
  const dx = child.x - parent.x, dy = child.y - parent.y;
  const r = Math.hypot(dx, dy) || 1;
  const vx = child.vx - (parent.vx || 0), vy = child.vy - (parent.vy || 0);
  const mu = G * parent.mass;
  const v2 = vx * vx + vy * vy;
  const E = v2 / 2 - mu / r;
  const h = Math.abs(dx * vy - dy * vx);
  return Math.sqrt(Math.max(0, 1 + 2 * E * h * h / (mu * mu)));
}

// Profundidad jerárquica: 1 = luna directa, 2 = luna de luna...
function moonDepth(b) {
  let d = 0, c = b;
  while (c && c.moonOf) { d++; c = c.moonOf; }
  return d;
}

// Una luna deja de estar capturada y vuelve a la dinámica solar
function detachMoon(m, p, reason) {
  m.moonOf = null;
  m.bindCount = 0;
  m._unstable = 0;
  logEvent('separación de luna', m.name + ' dejó de orbitar a ' + p.name, reason);
  notify(m.name + ' se separó de ' + p.name, reason, '🌬️');
}

// Recorrido seguro de la cadena de padres (evita ciclos infinitos)
function chainHas(root, target) {
  let c = root;
  for (let k = 0; k < 8 && c; k++) {
    if (c === target) return true;
    c = c.moonOf;
  }
  return false;
}

// Parejas de cuerpos muy cerca (para subpasos adaptativos y fricción densa)
function countClosePairs(group = bodies) {
  const R = CFG.densityRadius * DIST_SCALE;
  let n = 0;
  for (let i = 0; i < group.length; i++) {
    for (let j = i + 1; j < group.length; j++) {
      if (Math.hypot(group[i].x - group[j].x, group[i].y - group[j].y) < R) n++;
    }
  }
  return n;
}

// Anillo de asteroides: cuerpos pequeños con órbitas muy parecidas se circularizan,
// comparten semieje y se reparten a lo largo del anillo (no chocan entre sí).
const RING_BAND = 0.22;        // diferencia máxima de semieje para considerarse compañeros de anillo
const RING_CONTACT = 0.5;       // solapamiento profundo (fracción de radios) que sí fusiona
function starOrbitInfo(b) {
  const r = Math.hypot(b.x, b.y) || 1;
  const mu = G * star.mass;
  const v2 = b.vx * b.vx + b.vy * b.vy;
  const E = v2 / 2 - mu / r;
  if (E >= 0) return null;
  const a = -mu / (2 * E);
  const h = Math.abs(b.x * b.vy - b.y * b.vx);
  const e = Math.sqrt(Math.max(0, 1 + 2 * E * h * h / (mu * mu)));
  const rp = a * (1 - e);
  return { b, r, a, v2, E, h, e, rp };
}
function isSmallBody(b) {
  return !b.moonOf && (bodyTier(b) === 'asteroid' || bodyTier(b) === 'dwarf');
}
function asteroidCohesion(dt) {
  const mu = G * star.mass;
  const info = [];
  for (const b of bodies) {
    if (!isSmallBody(b)) continue;
    const o = starOrbitInfo(b);
    if (o) info.push(o);
  }
  const w = dt * 60 * 0.016;
  for (let i = 0; i < info.length; i++) {
    for (let j = i + 1; j < info.length; j++) {
      const A = info[i], B = info[j];
      const m = (A.a + B.a) / 2;
      if (Math.abs(A.a - B.a) > RING_BAND * m) continue;
      // 1) Circularizar hacia el semieje medio: velocidad tangente de una elipse con a=m,
      //    y amortiguar la velocidad radial. Así los compañeros comparten órbita.
      for (const o of [A, B]) {
        const ux = o.b.x / o.r, uy = o.b.y / o.r;
        const tx = -uy, ty = ux;                 // tangente antihoraria
        const vtT = Math.sqrt(Math.max(1, mu * (2 / o.r - 1 / m)));
        const vr = o.b.vx * ux + o.b.vy * uy;
        const vt = o.b.vx * tx + o.b.vy * ty;
        const dvt = (vtT - vt) * 0.05;
        const dvr = -vr * 0.10;
        o.b.vx += (tx * dvt + ux * dvr) * w;
        o.b.vy += (ty * dvt + uy * dvr) * w;
      }
      // 2) Amortiguar velocidad relativa entre compañeros
      const rvx = A.b.vx - B.b.vx, rvy = A.b.vy - B.b.vy;
      const k = 0.030 * w;
      A.b.vx -= rvx * k; A.b.vy -= rvy * k;
      B.b.vx += rvx * k; B.b.vy += rvy * k;
      // 3) Repartir a lo largo del arco: si van por el mismo ángulo y cerca, separarlos en tangente
      const angA = Math.atan2(A.b.y, A.b.x), angB = Math.atan2(B.b.y, B.b.x);
      let da = angB - angA;
      if (da > Math.PI) da -= TAU; else if (da < -Math.PI) da += TAU;
      const closeR = Math.hypot(A.b.x - B.b.x, A.b.y - B.b.y);
      if (Math.abs(da) < 0.25 && closeR < 0.12 * m) {
        const spread = 0.012 * w * (1 - Math.abs(da) / 0.25);
        A.b.vx -= (-A.b.y / A.r) * spread; A.b.vy -= (A.b.x / A.r) * spread;
        B.b.vx += (-B.b.y / B.r) * spread; B.b.vy += (B.b.x / B.r) * spread;
      }
    }
  }
  // Guardia de periapsis: si una pequeña órbita roza la estrella, se impulsa tangencialmente
  // para levantarla y evitar caídas en espiral.
  const SAFE_RP = 700;
  for (const o of info) {
    if (o.rp < SAFE_RP) {
      const tx = -o.b.y / o.r, ty = o.b.x / o.r;
      const boost = (SAFE_RP - o.rp) * 0.0022 * w;
      o.b.vx += tx * boost; o.b.vy += ty * boost;
    }
  }
}

// Empuje entre compañeros de anillo: se reparten como si tuvieran un cuerpo blando,
// comparable a la gravedad mutua para que no lleguen a solaparse y fusionarse.
function applyRingPush(a, b, dt) {
  const d = Math.hypot(a.x - b.x, a.y - b.y) || 0.001;
  const contact = a.radius + b.radius;
  const zone = 3.0 * contact;
  if (d >= zone) return;
  const nx = (a.x - b.x) / d, ny = (a.y - b.y) / d;
  const f = (zone - d) / zone;
  const mt = a.mass + b.mass;
  const ta = b.mass / mt, tb = a.mass / mt;
  // Repulsión radial algo mayor que la gravedad mutua para mantener el anillo suelto
  const g = G * mt / Math.max(d * d, (contact * 0.8) * (contact * 0.8));
  const push = g * dt * 1.35 * f;
  a.vx += nx * push * ta; a.vy += ny * push * ta;
  b.vx -= nx * push * tb; b.vy -= ny * push * tb;
  // Frenar la velocidad de aproximación normal
  const rvx = a.vx - b.vx, rvy = a.vy - b.vy;
  const vrn = rvx * nx + rvy * ny;
  if (vrn < 0) {
    // Contacto: rebote casi elástico para que los pequeños no pierdan energía orbital
    const bounce = d < contact ? 0.72 : 0;
    const damp = 0.25 * f;
    const jimp = -(1 + bounce) * vrn;
    a.vx += nx * jimp * ta; a.vy += ny * jimp * ta;
    b.vx -= nx * jimp * tb; b.vy -= ny * jimp * tb;
    const vrn2 = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (vrn2 < 0) {
      a.vx -= nx * vrn2 * damp * ta; a.vy -= ny * vrn2 * damp * ta;
      b.vx += nx * vrn2 * damp * tb; b.vy += ny * vrn2 * damp * tb;
    }
  }
}

/* ---------------- Física ---------------- */
function applyGravity(o, p) {
  const dx = o.x - p.x, dy = o.y - p.y;
  const d = Math.hypot(dx, dy) || 0.001;
  const sd = Math.max(d, CFG.soft);
  const a = G * o.mass / (sd * sd);
  p.ax += a * dx / sd;
  p.ay += a * dy / sd;
}

function flareInfluence(p, strength) {
  if (p.moonOf) return;
  strength = (strength || 1) * CFG.flareStrength;
  const dx = p.x - star.x, dy = p.y - star.y;
  const r = Math.hypot(dx, dy) || 1;
  const ux = dx / r, uy = dy / r;
  const vr = p.vx * ux + p.vy * uy;
  const massFactor = Math.min(1, 6 / p.mass);
  const near = Math.max(0, 1 - r / (CFG.flareNear * DIST_SCALE));
  const far = Math.max(0, 1 - r / (CFG.flareFar * DIST_SCALE));
  const distFactor = (CFG.flareDampNear * near + CFG.flareDampFar * far) * strength;
  const damp = 0.45 * massFactor * distFactor;
  p.vx -= ux * vr * damp;
  p.vy -= uy * vr * damp;
  const nearPush = Math.max(0, 1 - r / (CFG.flarePushR * DIST_SCALE));
  const push = CFG.flarePush * nearPush * massFactor * strength;
  p.vx += ux * push;
  p.vy += uy * push;
}

function dampMoon(moon, parent) {
  const dx = moon.x - parent.x, dy = moon.y - parent.y;
  const r = Math.hypot(dx, dy) || 1;
  const ux = dx / r, uy = dy / r;
  const rvx = moon.vx - (parent.vx || 0), rvy = moon.vy - (parent.vy || 0);
  const vr = rvx * ux + rvy * uy;
  const damp = CFG.moonDamp * Math.min(1, CFG.moonDampMass / moon.mass);
  moon.vx -= ux * vr * damp;
  moon.vy -= uy * vr * damp;
}

let flares = [];
let pulseTimer = 2.5;
function spawnFlare(x, y, strength) {
  flares.push({
    x, y, r: star.radius * 0.8,
    speed: 240 + Math.min(120, strength * 12),
    maxR: star.radius * 2.5 + 260 + Math.min(160, strength * 15),
    rot: Math.random() * TAU, alpha: 1
  });
  if (flares.length > 8) flares.shift();
}
function updateFlares(dt) {
  for (let i = flares.length - 1; i >= 0; i--) {
    const f = flares[i];
    f.r += f.speed * dt;
    f.rot += dt * 0.6;
    f.alpha = Math.max(0, 1 - (f.r - star.radius * 0.8) / (f.maxR - star.radius * 0.8));
    if (f.alpha <= 0) flares.splice(i, 1);
  }
}
function drawFlare(f) {
  const a = f.alpha;
  const g = ctx.createRadialGradient(f.x, f.y, f.r * 0.2, f.x, f.y, f.r);
  g.addColorStop(0, 'rgba(255,224,140,' + (0.28 * a) + ')');
  g.addColorStop(0.7, 'rgba(255,150,60,' + (0.12 * a) + ')');
  g.addColorStop(1, 'rgba(255,120,40,0)');
  ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, TAU);
  ctx.fillStyle = g; ctx.fill();
  ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, TAU);
  ctx.strokeStyle = 'rgba(255,205,115,' + (0.55 * a) + ')';
  ctx.lineWidth = 3 / cam.zoom; ctx.stroke();
  ctx.strokeStyle = 'rgba(255,215,150,' + (0.32 * a) + ')';
  ctx.lineWidth = 1.4 / cam.zoom;
  for (let k = 0; k < 14; k++) {
    const ang = f.rot + (k / 14) * TAU;
    const r0 = f.r * 0.85, r1 = f.r * 0.85 + f.r * 0.32;
    ctx.beginPath();
    ctx.moveTo(f.x + Math.cos(ang) * r0, f.y + Math.sin(ang) * r0);
    ctx.lineTo(f.x + Math.cos(ang) * r1, f.y + Math.sin(ang) * r1);
    ctx.stroke();
  }
}

function integrateGravity(group, dt) {
  function computeAccels() {
    for (const p of group) { p.ax = 0; p.ay = 0; }
    for (const p of group) {
      for (const o of group) if (o !== p) applyGravity(o, p);
      applyGravity(star, p);
    }
  }

  // Subpasos independientes de la velocidad de reproducción.
  let sub = 1;
  if (CFG.adaptiveSteps && group.length <= 160) {
    const close = countClosePairs(group);
    sub = Math.min(CFG.maxSubsteps, sub + Math.min(2, Math.floor(close / 6)));
  }
  const sdt = dt / sub;

  if (CFG.integrator === 'verlet') {
    // Velocity Verlet: conserva energía, las órbitas no se encogen ni derivan
    for (let s = 0; s < sub; s++) {
      computeAccels();
      for (const p of group) {
        p.x += p.vx * sdt + 0.5 * p.ax * sdt * sdt;
        p.y += p.vy * sdt + 0.5 * p.ay * sdt * sdt;
      }
      for (const p of group) { p.vx += 0.5 * p.ax * sdt; p.vy += 0.5 * p.ay * sdt; }
      computeAccels();
      for (const p of group) { p.vx += 0.5 * p.ax * sdt; p.vy += 0.5 * p.ay * sdt; }
    }
  } else {
    // Euler semi-implícito clásico
    for (let s = 0; s < sub; s++) {
      computeAccels();
      for (const p of group) {
        p.vx += p.ax * sdt;
        p.vy += p.ay * sdt;
        p.x += p.vx * sdt;
        p.y += p.vy * sdt;
      }
    }
  }

}

function update(dt) {
  if (paused) return;

  // Colisiones
  const dead = new Set();
  const kept = [];
  let flareTriggered = false, flareStrength = 0;
  for (let i = 0; i < bodies.length; i++) {
    if (dead.has(i)) continue;
    const a = bodies[i];
    if (!a.moonOf && Math.hypot(a.x - star.x, a.y - star.y) < star.radius + a.radius) {
      dead.add(i);
      star.mass += a.mass;
      logEvent('impacto solar', a.name + ' absorbido por la estrella', 'masa añadida ' + a.mass.toFixed(1) + ' u');
      notify('🔥 ' + a.name + ' cayó en la estrella', 'Masa absorbida: ' + a.mass.toFixed(1) + ' u', '🔥');
      flareTriggered = true;
      flareStrength = Math.max(flareStrength, a.mass);
      continue;
    }
    let hit = false;
    for (let j = i + 1; j < bodies.length; j++) {
      if (dead.has(j)) continue;
      const b = bodies[j];
      const parent = a.mass >= b.mass ? a : b;
      const child = parent === a ? b : a;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      // Un candidato ya provisionado como luna (bindCount alto) no se fusiona en el núcleo
      // mientras espera los ticks de captura: evita que una luna estable desaparezca al formarse.
      const provisional = (child.bindCount || 0) >= 3 && orbitsAround(parent, child);
      // Compañeros de anillo: dos pequeños ligados al sol con semiejes muy parecidos.
      // No se fusionan por simple contacto; solo al solaparse en profundidad (evita choques
      // que destruyen el anillo mientras comparten órbita).
      let ringmate = false;
      if (isSmallBody(a) && isSmallBody(b)) {
        const oa = starOrbitInfo(a), ob = starOrbitInfo(b);
        if (oa && ob && Math.abs(oa.a - ob.a) < RING_BAND * (oa.a + ob.a) / 2) ringmate = true;
      }
      // Cuerpos pequeños similares no se fusionan al chocar (rebote suave);
      // solo un pequeño mucho mayor (≥3×) puede absorberlos como polvo/guijarros.
      const smallPair = isSmallBody(a) && isSmallBody(b);
      const ratio = smallPair ? Math.max(a.mass, b.mass) / Math.max(0.04, Math.min(a.mass, b.mass)) : 0;
      const accrete = smallPair && ratio >= 3;
      const collides = ringmate
        ? (accrete && d < RING_CONTACT * (a.radius + b.radius))
        : orbitsAround(parent, child)
          ? (!provisional && d < CFG.moonFusion * parent.radius)
          : smallPair
            ? (accrete && d < a.radius + b.radius)
            : d < a.radius + b.radius;
      if (collides) {
        const m = mergeBodies(a, b);
        kept.push(m);
        for (const o of bodies) if (o.moonOf === parent) o.moonOf = m;
        const moons = bodies.filter(o => o.moonOf === m);
        if (moons.length) {
          spawnFlare(m.x, m.y, 0.7);
          for (const moon of moons) dampMoon(moon, m);
          logEvent('pulso planetario', m.name + ' emite un pulso al absorber masa',
            'amortigua la órbita de ' + moons.length + ' luna(s)');
        }
        logEvent('fusión', parent.name + ' absorbe a ' + child.name,
          'masa resultante ' + m.mass.toFixed(1) + ' u');
        notify(parent.name + ' se fusionó con ' + child.name,
          parent.mass.toFixed(1) + ' u + ' + child.mass.toFixed(1) + ' u → ' + m.mass.toFixed(1) + ' u',
          '💥');
        dead.add(i); dead.add(j); hit = true; break;
      } else if (isSmallBody(a) && isSmallBody(b)) {
        applyRingPush(a, b, dt);
      }
    }
    if (!hit) kept.push(a);
  }
  bodies = kept;
  const alive = new Set(bodies);
  for (const b of bodies) if (b.moonOf && !alive.has(b.moonOf)) b.moonOf = null;

  if (flareTriggered) {
    const strength = Math.min(2.2, 0.8 + flareStrength / 6);
    spawnFlare(star.x, star.y, strength);
    for (const b of bodies) flareInfluence(b, CFG.flareImpact);
    flareTriggered = false;
    flareStrength = 0;
  }

  pulseTimer -= dt;
  if (pulseTimer <= 0) {
    pulseTimer = CFG.flareInterval * (0.6 + Math.random() * 0.8);
    spawnFlare(star.x, star.y, 0.5 + Math.random() * 1.2);
    for (const b of bodies) flareInfluence(b, 1);
  }

  integrateGravity(bodies, dt);

  // Fricción suave en apilamientos físicos locales: cuerpos muy próximos entre sí
  // (no simples vecinos de órbita, que forman el anillo y no deben frenarse)
  if (CFG.densityDrag > 0) {
    for (const p of bodies) {
      if (p.moonOf) continue;
      const R = Math.max(36, 5 * p.radius);
      let n = 0;
      for (const o of bodies) {
        if (o === p || o.moonOf) continue;
        if (Math.hypot(p.x - o.x, p.y - o.y) < R) n++;
      }
      if (n > 1) {
        const k = Math.min(0.05, CFG.densityDrag * (n - 1) * dt);
        p.vx *= 1 - k; p.vy *= 1 - k;
      }
    }
  }
  for (const p of bodies) {
    p.rot += p.rotV * dt * 60;
    trackStat(p);
    trackRevolutions(p);
  }

  for (let i = bodies.length - 1; i >= 0; i--) {
    const b = bodies[i];
    if (b.moonOf && bodies.includes(b.moonOf)) continue;
    if (Math.hypot(b.x - star.x, b.y - star.y) > KILL_DIST) {
      logEvent('escape', b.name + ' escapó del sistema',
        'distancia ' + Math.hypot(b.x, b.y).toFixed(0) + ' u · cuerpo borrado');
      notify(b.name + ' escapó del sistema', 'Se alejó demasiado y fue borrado', '🚀');
      bodies.splice(i, 1);
    }
  }

  if (bodies.length > CFG.maxBodies) bodies.length = CFG.maxBodies;
  {
    const aliveNow = new Set(bodies);
    for (const b of bodies) if (b.moonOf && !aliveNow.has(b.moonOf)) b.moonOf = null;
  }

  // Estabilidad de lunas: órbita relativa al padre dentro de su esfera de Hill
  for (const m of bodies) {
    if (!m.moonOf) continue;
    const p = m.moonOf;
    if (!bodies.includes(p)) { m.moonOf = null; continue; }
    // Jerarquía limitada: una luna de luna muy excéntrica se desprende
    if (p.moonOf && moonDepth(m) > CFG.hierMaxDepth && relativeEcc(m, p) > CFG.hierDetachEcc) {
      detachMoon(m, p, 'luna de luna con órbita inestable (nivel ' + moonDepth(m) + ')');
      continue;
    }
    const rH = hillRadius(p);
    const rMin = CFG.hillInner * p.radius;      // zona segura interior
    const rMax = CFG.hillOuter * rH;            // límite exterior de la Hill
    let dx = m.x - p.x, dy = m.y - p.y;
    let r = Math.hypot(dx, dy) || 1;
    // Cuenta pasos físicos fuera de la Hill: solo se libera si la inestabilidad es persistente
    if (r > rMax * 2.0) {
      m._unstable = (m._unstable || 0) + 1;
      if (m._unstable >= 40) {
        detachMoon(m, p, 'permanece fuera de la esfera de Hill (' + Math.round(r) + ' u)');
        continue;
      }
    } else { m._unstable = 0; }
    // La gravedad ya avanzó el tiempo: aquí solo se corrige la velocidad relativa.
    // Sin recolocar la luna ni impedir artificialmente su escape.
    if (r > rMax * 2 || rMax <= rMin) continue;
    const ux = dx / r, uy = dy / r;
    const vr = (m.vx - p.vx) * ux + (m.vy - p.vy) * uy;
    const damp = 1 - Math.pow(0.96, dt * 60);
    let correction = -vr * damp;
    if (r > rMax * 0.85 && vr > 0) {
      correction -= vr * (1 - Math.exp(-4 * dt));
    }
    if (r < rMin && vr < 0) {
      correction -= vr * (1 - Math.exp(-8 * dt));
    }
    m.vx += ux * correction;
    m.vy += uy * correction;
  }

  // Captura de lunas: solo cuerpos estables (ligados, en zona segura, poca excentricidad)
  for (const c of bodies) {
    let parent = null, pd = Infinity;
    for (const p of bodies) {
      if (p === c) continue;
      if (!orbitsAround(p, c)) continue;
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < pd) { pd = d; parent = p; }
    }
    const rH = parent ? hillRadius(parent) : 0;
    const depth = parent && parent.moonOf ? moonDepth(parent) + 1 : 1;
    const stable = !!(parent
      && parent !== c
      && parent.mass > c.mass * 0.5
      && !chainHas(parent, c)
      && pd < CFG.captureRadius * rH
      && pd > 0.1 * rH
      && depth <= CFG.hierMaxDepth
      && relativeEcc(c, parent) < CFG.captureEccMax);
    if (stable) {
      c.bindCount = (c.bindCount || 0) + 1;
      if (c.bindCount >= CFG.captureTicks && !c.moonOf) {
        c.moonOf = parent;
        c.bindCount = 0;
        c._unstable = 0;
        // Se conserva la velocidad natural de la captura: la órbita puede ser elíptica
        if (gameMode !== 'solar') c.name = moonName();
        // Un asteroide que consigue una luna recibe nombre propio (deja de ser "Asteroide N")
        let renamed = false;
        if (gameMode !== 'solar' && /^Asteroide\s+\d+$/.test(parent.name)) {
          parent.name = properName();
          renamed = true;
          logEvent('nombramiento', parent.name + ' obtuvo nombre propio al capturar una luna',
            'antes era un asteroide sin nombre · ahora con satélite estable');
        }
        logEvent('captura de luna', parent.name + ' tiene una luna: ' + c.name,
          'Satélite estable · masa ' + c.mass.toFixed(1) + ' u · excentricidad ' + relativeEcc(c, parent).toFixed(2));
        notify(parent.name + ' capturó una luna: ' + c.name,
          (renamed ? 'Nuevo nombre propio · ' : '') + 'Satélite · masa ' + c.mass.toFixed(1) + ' u · orbita a ' + parent.name, '🌙');
      }
    } else {
      c.bindCount = 0;
    }
  }

  // Cohesión de asteroides con órbitas parecidas (formación de anillo)
  asteroidCohesion(dt);

  // Sanidad: retira cuerpos con coordenadas o velocidades no finitas (evita cámara NaN y bloqueos)
  for (let i = bodies.length - 1; i >= 0; i--) {
    const b = bodies[i];
    if (![b.x, b.y, b.vx, b.vy].every(Number.isFinite)) {
      logEvent('aviso', b.name + ' retirado por datos no válidos', 'coordenada o velocidad NaN/∞');
      bodies.splice(i, 1);
    }
  }
  if (selected && !bodies.includes(selected)) { selected = null; followTarget = null; }
}

/* ---------------- Fondo ----------------
   El fondo vive en fondo.js (drawBackground). Por el momento es un gris oscuro
   con textura suave y sin estrellas; el antiguo cielo estrellado queda ahí guardado. */

function drawStar() {
  const g = ctx.createRadialGradient(star.x, star.y, 0, star.x, star.y, star.radius * 3.2);
  g.addColorStop(0, 'rgba(255,252,209,0.95)');
  g.addColorStop(0.25, 'rgba(255,215,106,0.85)');
  g.addColorStop(0.6, 'rgba(255,150,40,0.25)');
  g.addColorStop(1, 'rgba(255,150,40,0)');
  ctx.beginPath(); ctx.arc(star.x, star.y, star.radius * 3.2, 0, TAU);
  ctx.fillStyle = g; ctx.fill();
  ctx.beginPath(); ctx.arc(star.x, star.y, star.radius, 0, TAU);
  ctx.fillStyle = '#ffd76a'; ctx.fill();
  ctx.beginPath(); ctx.arc(star.x - star.radius * 0.25, star.y - star.radius * 0.25, star.radius * 0.55, 0, TAU);
  ctx.fillStyle = '#fff3c4'; ctx.fill();
}

function dominantSource(p) {
  let best = star, bestA = 0;
  const rs = Math.hypot(p.x - star.x, p.y - star.y) || 1;
  bestA = G * star.mass / (rs * rs);
  for (const b of bodies) {
    if (b === p) continue;
    const d = Math.hypot(p.x - b.x, p.y - b.y) || 1;
    const a = G * b.mass / (d * d);
    if (a > bestA) { bestA = a; best = b; }
  }
  return best;
}

function drawOrbitEllipse(p) {
  if (!layers.trails) return;
  const o = dominantSource(p);
  const ovx = o.vx || 0, ovy = o.vy || 0;
  const dx = p.x - o.x, dy = p.y - o.y;
  const r = Math.hypot(dx, dy) || 1;
  const vx = p.vx - ovx, vy = p.vy - ovy;
  const mu = G * o.mass;
  const v2 = vx * vx + vy * vy;
  const eps = v2 / 2 - mu / r;
  if (eps >= 0) return;
  const h = dx * vy - dy * vx;
  const ex = (vy * h) / mu - dx / r;
  const ey = (-vx * h) / mu - dy / r;
  const e = Math.hypot(ex, ey);
  if (e >= 1) return;
  const a = -mu / (2 * eps);
  const omega = Math.atan2(ey, ex);
  const ell = a * (1 - e * e);
  const apo = a * (1 + e);
  const escapes = apo > KILL_DIST;
  ctx.beginPath();
  const N = 140;
  for (let k = 0; k <= N; k++) {
    const nu = (k / N) * TAU;
    const rr = ell / (1 + e * Math.cos(nu));
    const ang = nu + omega;
    const x = o.x + Math.cos(ang) * rr;
    const y = o.y + Math.sin(ang) * rr;
    if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  const tier = TIER[bodyTier(p)];
  ctx.strokeStyle = escapes ? 'rgba(255,105,105,0.5)' : 'rgba(150,170,210,0.22)';
  ctx.lineWidth = tier.width / cam.zoom;
  ctx.setLineDash(escapes ? [7 / cam.zoom, 5 / cam.zoom] : [4 / cam.zoom, 4 / cam.zoom]);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawPlanet(p) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  const r = p.radius, pal = p.pal;
  if (r > 5) {
    const glow = ctx.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 1.6);
    glow.addColorStop(0, 'rgba(200,200,210,0.10)');
    glow.addColorStop(1, 'rgba(200,200,210,0)');
    ctx.beginPath(); ctx.arc(0, 0, r * 1.6, 0, TAU);
    ctx.fillStyle = glow; ctx.fill();
  }
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
  ctx.fillStyle = pal.base; ctx.fill();
  if (r >= 3.5) {
    const n = 2 + ((hash(p.seed) * 4) | 0);
    for (let k = 0; k < n; k++) {
      const ca = hash(p.seed + k * 3.7) * TAU;
      const cd = hash(p.seed + k * 5.1) * r * 0.55;
      const cr = (0.10 + hash(p.seed + k * 7.3) * 0.18) * r;
      ctx.beginPath();
      ctx.arc(Math.cos(ca) * cd, Math.sin(ca) * cd, cr, 0, TAU);
      ctx.fillStyle = pal.crater; ctx.fill();
      ctx.beginPath();
      ctx.arc(Math.cos(ca) * cd - cr * 0.25, Math.sin(ca) * cd - cr * 0.25, cr * 0.55, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill();
    }
  }
  const g = ctx.createRadialGradient(-r * 0.4, -r * 0.4, r * 0.1, 0, 0, r);
  g.addColorStop(0, pal.hi);
  g.addColorStop(0.45, 'rgba(0,0,0,0)');
  g.addColorStop(1, pal.shadow);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
  ctx.fillStyle = g; ctx.fill();
  ctx.restore();

  if (layers.arrows) {
    const vlen = Math.hypot(p.vx, p.vy) * 0.22;
    if (vlen > 2) {
      const ang = Math.atan2(p.vy, p.vx);
      const ex = p.x + Math.cos(ang) * vlen, ey = p.y + Math.sin(ang) * vlen;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y); ctx.lineTo(ex, ey);
      ctx.strokeStyle = 'rgba(230,240,255,0.5)';
      ctx.lineWidth = 1.4 / cam.zoom;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - 7 / cam.zoom * Math.cos(ang - 0.38), ey - 7 / cam.zoom * Math.sin(ang - 0.38));
      ctx.lineTo(ex - 7 / cam.zoom * Math.cos(ang + 0.38), ey - 7 / cam.zoom * Math.sin(ang + 0.38));
      ctx.closePath();
      ctx.fillStyle = 'rgba(230,240,255,0.55)';
      ctx.fill();
    }
  }
}

function drawSelection() {
  if (!selected || !bodies.includes(selected)) { selected = null; return; }
  const p = selected;
  ctx.beginPath();
  ctx.moveTo(star.x, star.y); ctx.lineTo(p.x, p.y);
  ctx.strokeStyle = 'rgba(255,215,106,0.25)';
  ctx.lineWidth = 1 / cam.zoom;
  ctx.setLineDash([6 / cam.zoom, 5 / cam.zoom]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.radius + 7 / cam.zoom, 0, TAU);
  ctx.strokeStyle = 'rgba(255,215,106,0.9)';
  ctx.lineWidth = 1.6 / cam.zoom;
  ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const sx = (p.x - cam.x) * cam.zoom + W / 2;
  const sy = (p.y - cam.y) * cam.zoom + H / 2;
  ctx.font = '12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(225,235,255,0.92)';
  ctx.fillText(p.name, sx, sy + p.radius / cam.zoom + 16);
  ctx.restore();
}

// Predicción gravitatoria sobre una copia: no altera la partida.
// No anticipa fusiones, llamaradas aleatorias ni ayudas no gravitatorias.
let predictionCache = null;
function predictOrbit(x, y, vx, vy) {
  const key = [x, y, vx, vy, newRadius, CFG.integrator, CFG.soft,
    CFG.adaptiveSteps, CFG.maxSubsteps, G, KILL_DIST, star.mass].join('|');
  const now = performance.now();
  if (predictionCache && predictionCache.key === key && now - predictionCache.time < 250)
    return predictionCache.pts;
  const group = bodies.map(b => ({x:b.x, y:b.y, vx:b.vx, vy:b.vy, mass:b.mass, radius:b.radius}));
  const probe = {x, y, vx, vy, mass:massOf(newRadius), radius:radiusOf(massOf(newRadius))};
  group.push(probe);
  const pts = [];
  const r0 = Math.hypot(x - star.x, y - star.y) || 1;
  const steps = 2 * Math.max(260, Math.min(1800, Math.round(600 * Math.pow(r0 / (280 * DIST_SCALE), 1.5))));
  // Presupuesto de cálculo: en sistemas densos se acorta el horizonte, no el paso físico.
  const limit = Math.min(steps, Math.max(1, Math.floor(400000 / (group.length * group.length * (CFG.adaptiveSteps ? 3 : 1)))));
  for (let i = 0; i < limit; i++) {
    integrateGravity(group, PHYSICS_DT);
    if (!Number.isFinite(probe.x) || !Number.isFinite(probe.y)) break;
    pts.push({x:probe.x, y:probe.y});
    const d = Math.hypot(probe.x - star.x, probe.y - star.y);
    if (d < star.radius + probe.radius || d > KILL_DIST) break;
  }
  predictionCache = {key, time:now, pts};
  return pts;
}

function drawDragArrow() {
  if (!dragging || mode !== 'create') return;
  const s = s2w(ds.x, ds.y), e = s2w(de.x, de.y);
  const r = newRadius / cam.zoom;
  const pvx = (e.x - s.x) * SPEED_SCALE, pvy = (e.y - s.y) * SPEED_SCALE;
  const pts = layers.predict ? predictOrbit(s.x, s.y, pvx, pvy) : [];
  if (layers.predict && pts.length > 1) {
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.setLineDash([6 / cam.zoom, 5 / cam.zoom]);
    ctx.strokeStyle = 'rgba(150,220,255,0.35)';
    ctx.lineWidth = 1.2 / cam.zoom;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.beginPath();
  ctx.arc(s.x, s.y, r, 0, TAU);
  ctx.fillStyle = 'rgba(120,220,255,0.14)'; ctx.fill();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = 'rgba(120,220,255,0.7)';
  ctx.lineWidth = 1.5 / cam.zoom; ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(s.x, s.y); ctx.lineTo(e.x, e.y);
  ctx.strokeStyle = 'rgba(120,220,255,0.85)';
  ctx.lineWidth = 2 / cam.zoom; ctx.stroke();
  const ang = Math.atan2(e.y - s.y, e.x - s.x);
  const L = 10 / cam.zoom;
  ctx.beginPath();
  ctx.moveTo(e.x, e.y);
  ctx.lineTo(e.x - L * Math.cos(ang - 0.4), e.y - L * Math.sin(ang - 0.4));
  ctx.lineTo(e.x - L * Math.cos(ang + 0.4), e.y - L * Math.sin(ang + 0.4));
  ctx.closePath();
  ctx.fillStyle = 'rgba(120,220,255,0.9)'; ctx.fill();
}

function drawPreviewRing() {
  if (dragging || mode !== 'create') return;
  ctx.beginPath();
  ctx.arc(mx, my, newRadius, 0, TAU);
  ctx.fillStyle = 'rgba(120,220,255,0.12)'; ctx.fill();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(120,220,255,0.55)';
  ctx.lineWidth = 1.5; ctx.stroke();
  ctx.setLineDash([]);
}

function drawOrbitPreview() {
  if (mode !== 'orbital') return;
  const w = s2w(mx, my);
  const parent = circularParent(w.x, w.y);
  const r = Math.hypot(w.x - parent.x, w.y - parent.y) || 1;
  // Círculo de la futura órbita circular
  ctx.beginPath();
  ctx.arc(parent.x, parent.y, r, 0, TAU);
  ctx.setLineDash([6 / cam.zoom, 5 / cam.zoom]);
  ctx.strokeStyle = 'rgba(150,230,255,0.35)';
  ctx.lineWidth = 1.2 / cam.zoom;
  ctx.stroke();
  ctx.setLineDash([]);
  // Flecha de velocidad tangencial automática
  const tx = -(w.y - parent.y) / r, ty = (w.x - parent.x) / r;
  const vc = Math.sqrt(G * parent.mass / r);
  const L = Math.max(14, vc * 0.22) / cam.zoom;
  ctx.beginPath();
  ctx.moveTo(w.x, w.y);
  ctx.lineTo(w.x + tx * L, w.y + ty * L);
  ctx.strokeStyle = 'rgba(150,230,255,0.85)';
  ctx.lineWidth = 2 / cam.zoom;
  ctx.stroke();
  // Cuerpo fantasma con el tamaño de la rueda
  ctx.beginPath();
  ctx.arc(w.x, w.y, newRadius / cam.zoom, 0, TAU);
  ctx.fillStyle = 'rgba(120,220,255,0.14)'; ctx.fill();
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = 'rgba(120,220,255,0.7)';
  ctx.lineWidth = 1.5 / cam.zoom; ctx.stroke();
  ctx.setLineDash([]);
}

function draw(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 0, W, H);
  drawBackground(t || 0);
  ctx.setTransform(cam.zoom, 0, 0, cam.zoom, W / 2 - cam.x * cam.zoom, H / 2 - cam.y * cam.zoom);
  drawStar();
  if (layers.boundary) {
    ctx.beginPath();
    ctx.arc(star.x, star.y, KILL_DIST, 0, TAU);
    ctx.setLineDash([12 / cam.zoom, 9 / cam.zoom]);
    ctx.strokeStyle = 'rgba(255,95,95,0.34)';
    ctx.lineWidth = 1.5 / cam.zoom;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (layers.flare) for (const f of flares) drawFlare(f);
  for (const b of bodies) drawOrbitEllipse(b);
  for (const b of bodies) drawPlanet(b);
  drawSelection();
  drawDragArrow();
  drawOrbitPreview();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawPreviewRing();
}

/* =========================================================
   VENTANAS
   ========================================================= */
const modal = document.getElementById('modal');
const modalTitle = document.getElementById('modalTitle');
const modalBody = document.getElementById('modalBody');
const modalBackdrop = document.getElementById('modalBackdrop');
const dataWindow = document.getElementById('dataWindow');
let currentWindowKey = null;

const WINDOW_CONTENT = {
  info: { title: 'ℹ️ Información del sistema', body:
    '<b>📖 Cómo jugar</b><br>' +
    '<b>Dibujar:</b> con el botón Dibujar activo, mantén el clic izquierdo y arrastra: el punto es la posición y la flecha, la velocidad. Suelta para crear el cuerpo.<br>' +
    '<b>Órbita:</b> con la herramienta Órbita activa, pulsa cualquier punto: el cuerpo se crea con velocidad circular automática alrededor de la estrella (o del planeta más cercano si estás en su zona de influencia).<br>' +
    '<b>Tamaño:</b> gira la rueda del ratón para cambiar el tamaño del próximo cuerpo (se previsualiza con un círculo punteado).<br>' +
    '<b>Anillos:</b> los asteroides y planetas enano con órbitas parecidas se circularizan y se reparten a lo largo del anillo; solo se fusionan si se solapan en profundidad.<br>' +
    '<b>Vista:</b> botón derecho + rueda = zoom alrededor del cursor; botón derecho arrastrando = desplazar la vista.<br>' +
    '<b>Seleccionar:</b> activa Seleccionar y pulsa un cuerpo para abrir su ficha de datos orbitales.<br>' +
    '<b>Espacio:</b> pausa / reanuda la simulación. <b>Escape:</b> cierra ventanas o abre el menú de pausa.<br><br>' +
    '<b>🌌 Resumen del sistema</b><br>' +
    '<b>Gravedad:</b> F = G·m/d² entre todos los cuerpos; un cuerpo pequeño pero cercano atrae más que uno grande y lejano, de modo que puede formar lunas.<br>' +
    '<b>Colisiones:</b> al chocar, ambos cuerpos se fusionan y suman masa y momento. Un satélite que orbita a un planeta solo se fusiona si llega a su núcleo (el 50% de su radio).<br>' +
    '<b>Estrella:</b> absorbe cuerpos que chocan con ella y emite llamaradas; también emite pulsos aleatorios.<br>' +
    '<b>Escala:</b> las distancias espaciales están ×30; los radios son visuales, no a escala.<br>' +
    '<b>Ajustes:</b> todos estos valores son configurables desde la ventana ⚙️ Ajustes.' }
};

function renderWindow() {
  const key = currentWindowKey;
  if (!key) return;
  if (key === 'info') {
    modalTitle.textContent = WINDOW_CONTENT.info.title;
    modalBody.innerHTML = WINDOW_CONTENT.info.body;
  } else {
    modalBody.innerHTML = '';
    if (key === 'system') {
      modalTitle.textContent = '🌌 Esquema del sistema';
      buildSchematic(modalBody);
    } else if (key === 'planets') {
      modalTitle.textContent = '🪐 Cuerpos del sistema';
      buildPlanetList(modalBody);
    } else if (key === 'log') {
      modalTitle.textContent = '📜 Registro del sistema';
      buildLog(modalBody);
    } else if (key === 'settings') {
      modalTitle.textContent = '⚙️ Ajustes de simulación';
      buildSettings(modalBody);
    }
  }
}

function openWindow(key) {
  if (currentWindowKey === key) { closeWindow(); return; }
  currentWindowKey = key;
  modal.classList.add('open');
  modal.classList.toggle('wide', key === 'system');
  modalBackdrop.classList.add('open');
  updateWindowButtons();
  renderWindow();
}

function closeWindow() {
  currentWindowKey = null;
  modal.classList.remove('open', 'wide');
  modalBackdrop.classList.remove('open');
  updateWindowButtons();
}

function updateWindowButtons() {
  document.getElementById('btnHelp').classList.toggle('active', currentWindowKey === 'info');
  document.getElementById('btnSys').classList.toggle('active', currentWindowKey === 'system');
  document.getElementById('btnList').classList.toggle('active', currentWindowKey === 'planets');
  document.getElementById('btnLog').classList.toggle('active', currentWindowKey === 'log');
  document.getElementById('btnSettings').classList.toggle('active', currentWindowKey === 'settings');
}

modalBackdrop.addEventListener('click', closeWindow);
document.getElementById('modalClose').addEventListener('click', closeWindow);

/* =========================================================
   VENTANA DE AJUSTES
   ========================================================= */
function makeSlider(parent, opts) {
  const row = document.createElement('div');
  row.className = 'srow';
  const lbl = document.createElement('label');
  lbl.textContent = opts.label;
  const inp = document.createElement('input');
  inp.type = 'range';
  inp.min = opts.min;
  inp.max = opts.max;
  inp.step = opts.step || 0.01;
  inp.value = opts.value !== undefined ? opts.value : CFG[opts.key];
  const val = document.createElement('b');
  const fmt = opts.format || (v => v);
  val.textContent = fmt(inp.value);
  inp.addEventListener('input', () => {
    const v = parseFloat(inp.value);
    if (!opts.noBind) { CFG[opts.key] = v; saveCFG(); }
    val.textContent = fmt(inp.value);
    if (opts.onchange) opts.onchange(v);
  });
  row.append(lbl, inp, val);
  parent.append(row);
  return { row, inp, val };
}

function makeSelect(parent, opts) {
  const row = document.createElement('div');
  row.className = 'srow';
  const lbl = document.createElement('label');
  lbl.textContent = opts.label;
  const sel = document.createElement('select');
  sel.className = 'sel';
  for (const [val, txt] of opts.options) {
    const o = document.createElement('option');
    o.value = val; o.textContent = txt;
    sel.append(o);
  }
  sel.value = CFG[opts.key];
  const val = document.createElement('b');
  sel.addEventListener('change', () => {
    CFG[opts.key] = sel.value;
    saveCFG();
    val.textContent = sel.selectedOptions[0]?.textContent || '';
  });
  val.textContent = sel.selectedOptions[0]?.textContent || '';
  row.append(lbl, sel, val);
  parent.append(row);
}

function makeCheck(parent, opts) {
  const row = document.createElement('div');
  row.className = 'srow check';
  const lbl = document.createElement('label');
  lbl.textContent = opts.label;
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = !!CFG[opts.key];
  cb.addEventListener('change', () => { CFG[opts.key] = cb.checked; saveCFG(); });
  row.append(lbl, cb);
  parent.append(row);
}

function buildSettings(container) {
  container.innerHTML = '';
  let pendingDistScale = CFG.distScale;

  // ---------- Estabilidad orbital (Parte 1) ----------
  const s0 = document.createElement('div');
  s0.className = 'sect';
  s0.innerHTML = '<h4>🛡️ Estabilidad orbital</h4>';
  makeSelect(s0, { label: 'Integrador de gravedad', key: 'integrator', options: [
    ['verlet', 'Velocity Verlet (conserva energía)'],
    ['euler', 'Euler clásico (más simple)']
  ]});
  makeCheck(s0, { label: 'Subpasos adaptativos', key: 'adaptiveSteps' });
  makeSlider(s0, { label: 'Máx. subpasos', key: 'maxSubsteps', min: 2, max: 12, step: 1, format: v => (+v).toFixed(0) });
  makeSlider(s0, { label: 'Zona segura interior (× radio)', key: 'hillInner', min: 1.5, max: 5, step: 0.1, format: v => (+v).toFixed(1) + '×' });
  makeSlider(s0, { label: 'Límite exterior de la Hill', key: 'hillOuter', min: 0.4, max: 1, step: 0.05, format: v => (+v).toFixed(2) });
  makeSlider(s0, { label: 'Excentricidad máx. en captura', key: 'captureEccMax', min: 0.5, max: 0.98, step: 0.02, format: v => (+v).toFixed(2) });
  makeSlider(s0, { label: 'Fricción en zonas densas', key: 'densityDrag', min: 0, max: 0.2, step: 0.005, format: v => (+v).toFixed(3) });
  makeSlider(s0, { label: 'Radio de vecindad densa', key: 'densityRadius', min: 60, max: 600, step: 20, format: v => (+v).toFixed(0) + ' u' });
  makeSlider(s0, { label: 'Niveles de lunas de lunas', key: 'hierMaxDepth', min: 1, max: 3, step: 1, format: v => (+v).toFixed(0) });
  const n0 = document.createElement('div');
  n0.className = 'note';
  n0.textContent = 'Verlet reduce la deriva de energía; la zona interior evita caídas al núcleo; fuera del límite exterior la luna se libera a órbita solar; la fricción densa frena suavemente solo a cuerpos con vecinos; los niveles altos de jerarquía se desprenden si su órbita es muy excéntrica.';
  s0.append(n0);
  container.append(s0);

  // ---------- Clasificación de cuerpos ----------
  const sT = document.createElement('div');
  sT.className = 'sect';
  sT.innerHTML = '<h4>🪨 Tipos de cuerpo y grosor de órbita</h4>';
  makeSlider(sT, { label: 'Radio mín. planeta enano (px)', key: 'dwarfMin', min: 3, max: 12, step: 0.5, format: v => (+v).toFixed(1) + ' px' });
  makeSlider(sT, { label: 'Radio mín. planeta (px)', key: 'planetMin', min: 6, max: 24, step: 0.5, format: v => (+v).toFixed(1) + ' px' });
  const nT = document.createElement('div');
  nT.className = 'note';
  nT.textContent = 'Asteroide por debajo del umbral de enano; planeta enano entre ambos valores; planeta por encima del mayor. La línea de órbita es más fina en asteroides, media en enanos y más gruesa en planetas.';
  sT.append(nT);
  container.append(sT);

  // ---------- Llamaradas solares ----------
  const s1 = document.createElement('div');
  s1.className = 'sect';
  s1.innerHTML = '<h4>⚡ Llamaradas solares</h4>';
  makeSlider(s1, { label: 'Fuerza global', key: 'flareStrength', min: 0.1, max: 3, step: 0.1, format: v => (+v).toFixed(1) + '×' });
  makeSlider(s1, { label: 'Alcance cercano', key: 'flareNear', min: 200, max: 3000, step: 50, format: v => v + ' u' });
  makeSlider(s1, { label: 'Alcance lejano', key: 'flareFar', min: 1000, max: 6000, step: 100, format: v => v + ' u' });
  makeSlider(s1, { label: 'Amortiguación cercana', key: 'flareDampNear', min: 0, max: 1, step: 0.02, format: v => (+v).toFixed(2) });
  makeSlider(s1, { label: 'Empuje radial', key: 'flarePush', min: 0, max: 20, step: 0.5, format: v => (+v).toFixed(1) });
  makeSlider(s1, { label: 'Impulso por impacto', key: 'flareImpact', min: 0.5, max: 3, step: 0.1, format: v => (+v).toFixed(1) + '×' });
  makeSlider(s1, { label: 'Intervalo entre pulsos', key: 'flareInterval', min: 2, max: 15, step: 0.5, format: v => (+v).toFixed(1) + ' s' });
  container.append(s1);

  // ---------- Pulsos planetarios ----------
  const s2 = document.createElement('div');
  s2.className = 'sect';
  s2.innerHTML = '<h4>💫 Pulsos planetarios (al absorber masa)</h4>';
  makeSlider(s2, { label: 'Amortiguación de lunas', key: 'moonDamp', min: 0, max: 1, step: 0.02, format: v => (+v).toFixed(2) });
  makeSlider(s2, { label: 'Fusión al orbitar', key: 'moonFusion', min: 0.1, max: 1.5, step: 0.05, format: v => (+v).toFixed(2) + '×' });
  const n2 = document.createElement('div');
  n2.className = 'note';
  n2.textContent = '"Fusión al orbitar" indica qué fracción del radio del padre debe alcanzar una luna para fusionarse con él (el resto del tiempo, la luna orbita sin peligro).';
  s2.append(n2);
  container.append(s2);

  // ---------- Física ----------
  const s3 = document.createElement('div');
  s3.className = 'sect';
  s3.innerHTML = '<h4>🌌 Física del espacio</h4>';
  makeSlider(s3, { label: 'Suavizado de singularidad', key: 'soft', min: 1, max: 100, step: 1, format: v => (+v).toFixed(0) + ' u' });
  makeSlider(s3, { label: 'Máx. cuerpos', key: 'maxBodies', min: 50, max: 500, step: 10, format: v => (+v).toFixed(0) });
  makeSlider(s3, { label: 'Límite del sistema (círculo rojo / destrucción)', key: 'killDist', min: 500, max: 20000, step: 100, format: v => (+v).toFixed(0) + ' ×escala' });
  const nk = document.createElement('div');
  nk.className = 'note';
  nk.textContent = 'Es el radio del círculo rojo del lienzo: los cuerpos que lo cruzan se destruyen. Las órbitas que lo rebasan se dibujan en rojo.';
  s3.append(nk);
  makeSlider(s3, { label: 'Factor de esfera de Hill', key: 'hillFactor', min: 1, max: 10, step: 0.5, format: v => (+v).toFixed(1) });
  container.append(s3);

  // ---------- Cámara y captura ----------
  const s4 = document.createElement('div');
  s4.className = 'sect';
  s4.innerHTML = '<h4>📷 Cámara y captura de lunas</h4>';
  makeSlider(s4, { label: 'Zoom mínimo', key: 'zoomMin', min: 0.001, max: 0.5, step: 0.001, format: v => (+v).toFixed(2) + '×' });
  makeSlider(s4, { label: 'Zoom máximo', key: 'zoomMax', min: 1, max: 10, step: 0.5, format: v => (+v).toFixed(1) + '×' });
  makeSlider(s4, { label: 'Radio de captura (× Hill)', key: 'captureRadius', min: 0.3, max: 1, step: 0.05, format: v => (+v).toFixed(2) });
  makeSlider(s4, { label: 'Velocidad máxima en captura', key: 'captureSpeed', min: 0.9, max: 1.5, step: 0.05, format: v => (+v).toFixed(2) + '×' });
  makeSlider(s4, { label: 'Ticks para capturar', key: 'captureTicks', min: 5, max: 100, step: 5, format: v => (+v).toFixed(0) });
  container.append(s4);

  // ---------- Escala espacial (requiere reinicio) ----------
  const s5 = document.createElement('div');
  s5.className = 'sect';
  s5.innerHTML = '<h4>⚠️ Escala espacial</h4>';
  makeSlider(s5, {
    label: 'Multiplicador de distancia',
    key: 'distScale', min: 10, max: 60, step: 1,
    value: CFG.distScale, noBind: true,
    format: v => (+v).toFixed(0) + '×',
    onchange: v => { pendingDistScale = v; }
  });
  const note = document.createElement('div');
  note.className = 'note warn';
  note.textContent = 'Cambiar la escala recalibra la gravedad (G ∝ escala²) y todas las órbitas. Pulsa "Aplicar y reiniciar" para que el nuevo valor surta efecto; el resto de ajustes se aplican al instante.';
  s5.append(note);
  const sact = document.createElement('div');
  sact.className = 'sact';
  const applyBtn = document.createElement('button');
  applyBtn.className = 'warn';
  applyBtn.textContent = '⚙️ Aplicar y reiniciar';
  applyBtn.addEventListener('click', () => {
    const old = CFG.distScale;
    CFG.distScale = pendingDistScale;
    recomputeDerived();
    saveCFG();
    accumulator = 0; predictionCache = null;
  bodies = []; selected = null; followTarget = null;
    dataWindow.classList.remove('open');
    seedCurrentMode();
    logEvent('ajustes', 'Escala espacial cambiada', old + '× → ' + CFG.distScale + '× · simulación reiniciada');
    notify('Escala aplicada', 'Simulación reiniciada con escala ' + CFG.distScale + '×', '⚙️');
    closeWindow();
  });
  sact.append(applyBtn);
  s5.append(sact);
  container.append(s5);

  // ---------- Pie: restaurar / cerrar ----------
  const foot = document.createElement('div');
  foot.className = 'sfoot';
  const resetBtn = document.createElement('button');
  resetBtn.className = 'ghost';
  resetBtn.textContent = '↺ Restaurar valores por defecto';
  resetBtn.addEventListener('click', () => {
    Object.assign(CFG, CFG_DEFAULTS);
    if (gameMode === 'solar') { CFG.killDist = 12000; CFG.zoomMin = Math.min(CFG.zoomMin, cam.zoom); }
    recomputeDerived();
    saveCFG();
    pendingDistScale = CFG.distScale;
    renderWindow();
    logEvent('ajustes', 'Ajustes restaurados a valores por defecto', '');
    notify('Ajustes restaurados', 'Todos los valores vuelven a los originales', '↺');
  });
  foot.append(resetBtn);
  const closeBtn = document.createElement('button');
  closeBtn.textContent = 'Cerrar';
  closeBtn.addEventListener('click', closeWindow);
  foot.append(closeBtn);
  container.append(foot);
}

/* =========================================================
   LISTA DE CUERPOS
   ========================================================= */
function makeBodyRow(b, depth) {
  const row = document.createElement('div');
  row.className = 'brow' + (selected === b ? ' sel' : '') + (depth > 0 ? ' moon' : '');
  if (depth > 0) row.style.marginLeft = (depth * 26) + 'px';

  const thumb = document.createElement('div');
  thumb.className = 'thumb';
  const sz = Math.max(14, Math.min(34, 10 + b.radius * 1.2));
  thumb.style.width = sz + 'px';
  thumb.style.height = sz + 'px';
  thumb.style.background =
    `radial-gradient(circle at 32% 32%, ${b.pal.hi}, ${b.pal.base} 45%, ${b.pal.shadow})`;

  const info = document.createElement('div');
  info.className = 'brow-info';

  const title = document.createElement('div');
  title.className = 'brow-title';
  const tier = TIER[bodyTier(b)];
  title.append(tier.icon + ' ');
  const nm = document.createElement('b'); nm.textContent = b.name;
  title.append(nm);
  const kind = document.createElement('span');
  kind.className = 'kind';
  kind.textContent = tier.label;
  title.append(kind);
  info.append(title);

  const s = b.stat || { n: 0 };
  const f = (v, n) => n > 1 ? v.toFixed(1) : '—';
  const line1 = document.createElement('div');
  line1.className = 'brow-line';
  line1.textContent = 'Masa ' + b.mass.toFixed(1) + ' u · Radio ' + b.radius.toFixed(1) + ' px';
  info.append(line1);
  const line2 = document.createElement('div');
  line2.className = 'brow-line';
  line2.textContent = 'Vel · med ' + f(s.spAvg, s.n) + ' · máx ' + f(s.spMax, s.n) + ' · mín ' + f(s.spMin, s.n);
  info.append(line2);
  const line3 = document.createElement('div');
  line3.className = 'brow-line';
  line3.textContent = 'Dist · med ' + f(s.dAvg, s.n) + ' · máx ' + f(s.dMax, s.n) + ' · mín ' + f(s.dMin, s.n);
  info.append(line3);
  const line4 = document.createElement('div');
  line4.className = 'brow-line';
  let rev = 'Vueltas a la estrella: ' + (b.revStar || 0);
  if (b.moonOf) rev += ' · a ' + b.moonOf.name + ': ' + (b.revParent || 0);
  line4.textContent = rev;
  info.append(line4);

  row.append(thumb, info);
  row.addEventListener('click', () => {
    focusBody(b);
    modalBody.querySelectorAll('.brow').forEach(el => el.classList.remove('sel'));
    row.classList.add('sel');
  });
  return row;
}

function renderTree(container, body, depth) {
  container.append(makeBodyRow(body, depth));
  const children = bodies.filter(o => o.moonOf === body).sort((a, b) => b.mass - a.mass);
  for (const c of children) renderTree(container, c, depth + 1);
}

/* ---------------- Esquema visual del sistema ---------------- */
function meanDistFromStar(b) {
  const s = b.stat;
  return (s && s.n > 1 && s.dAvg > 0) ? s.dAvg : Math.hypot(b.x - star.x, b.y - star.y);
}

function focusBody(b) {
  setMode('select');
  selected = b; followTarget = b; cam.x = b.x; cam.y = b.y;
  dataWindow.classList.add('open');
  modalBody.querySelectorAll('.brow').forEach(el => el.classList.remove('sel'));
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}

function buildSchematic(container) {
  const top = bodies.filter(b => !b.moonOf).sort((a, b) => meanDistFromStar(a) - meanDistFromStar(b));
  const wrap = document.createElement('div');
  wrap.className = 'sch-wrap';
  const head = document.createElement('div');
  head.className = 'sch-title';
  head.textContent = 'Esquema del sistema · radios a escala real, distancias comprimidas';
  wrap.append(head);

  if (!top.length) {
    const z = document.createElement('div');
    z.className = 'empty';
    z.textContent = 'Sin cuerpos todavía: usa el botón Dibujar para crear el primer planeta.';
    wrap.append(z);
    container.append(wrap);
    return;
  }

  const svg = svgEl('svg', { viewBox: '0 0 1000 300', class: 'sch-svg' });
  const maxR = Math.max(star.radius, ...top.map(b => b.radius));
  const k = 24 / maxR;
  const baseY = 238;
  const starX = 66;

  function metaIcons(g, x, y, b, starMass) {
    // ◯ anillo = diámetro · ● punto = masa (sin texto: el tooltip muestra el valor exacto)
    const mass = starMass !== undefined ? starMass : b.mass;
    const radius = starMass !== undefined ? star.radius : b.radius;
    const ring = svgEl('circle', { cx: x - 5, cy: y, r: Math.max(1.5, Math.min(4.5, radius * k * 0.45)), class: 'meta ring' });
    ring.setAttribute('title', 'Diámetro ' + (2 * radius).toFixed(1) + ' px');
    const dot = svgEl('circle', { cx: x + 5, cy: y, r: Math.max(1.6, Math.min(5, Math.sqrt(mass) * 0.9)), class: 'meta mass' });
    dot.setAttribute('title', 'Masa ' + mass.toFixed(1) + ' u');
    g.append(ring, dot);
  }
  function node(x, y, r, b, label, opts = {}) {
    const g = svgEl('g', { class: 'node' + (b === selected ? ' sel' : '') });
    const c = svgEl('circle', { cx: x, cy: y, r: r });
    if (opts.star) {
      c.setAttribute('fill', '#ffd76a');
      c.setAttribute('stroke', '#ffb84d');
      c.setAttribute('stroke-width', '1.5');
    } else {
      c.setAttribute('fill', b.pal.base);
      c.setAttribute('stroke', b.pal.hi);
      c.setAttribute('stroke-width', '1');
    }
    g.append(c);
    if (opts.moon) {
      const t = svgEl('text', { x: x + r + 4, y: y + 3, class: 'lbl moon', 'text-anchor': 'start' });
      t.textContent = label;
      g.append(t);
      metaIcons(g, x + r + 9, y + 12, b);
    } else {
      const t = svgEl('text', { x: x, y: y + r + 12, class: opts.star ? 'lbl star' : 'lbl name', 'text-anchor': 'middle' });
      t.textContent = label;
      g.append(t);
      metaIcons(g, x, y + r + 23, b, opts.star ? star.mass : undefined);
    }
    if (b) g.addEventListener('click', () => focusBody(b));
    svg.append(g);
  }
  function connector(x1, y1, x2, y2) {
    svg.append(svgEl('line', { x1: x1, y1: y1, x2: x2, y2: y2, class: 'conn' }));
  }

  node(starX, baseY, Math.max(7, star.radius * k), null, 'Estrella', { star: true });

  const n = top.length;
  const firstX = 160, lastX = 940;
  top.forEach((b, i) => {
    const x = n === 1 ? 560 : firstX + (lastX - firstX) * i / (n - 1);
    const r = Math.max(3, b.radius * k);
    node(x, baseY, r, b, shortName(b), {});
    const children = bodies.filter(o => o.moonOf === b).sort((a, b2) => b2.mass - a.mass);
    let parentTop = baseY - r;
    let cy = parentTop - 18;
    for (const c of children) {
      const cr = Math.max(2.5, c.radius * k);
      connector(x, parentTop, x, cy + cr);
      node(x, cy, cr, c, c.name, { moon: true });
      let childTop = cy - cr;
      let gy = childTop - 14;
      const gchildren = bodies.filter(o => o.moonOf === c).sort((a, b2) => b2.mass - a.mass);
      for (const gc of gchildren) {
        const gr = Math.max(2, gc.radius * k * 0.9);
        connector(x, childTop, x, gy + gr);
        node(x, gy, gr, gc, gc.name, { moon: true });
        gy -= gr * 2 + 11;
      }
      cy -= cr * 2 + 16;
      parentTop = cy + cr;
    }
  });

  wrap.append(svg);
  const cap = document.createElement('div');
  cap.className = 'sch-cap';
  cap.textContent = 'Pulsa un cuerpo para seguirlo en el mapa. Junto a cada cuerpo: ◯ anillo = diámetro y ● punto = masa (el tamaño del punto crece con la masa); pasa el ratón sobre ellos para ver el valor exacto. Espacio horizontal comprimido, no refleja la distancia real.';
  wrap.append(cap);
  container.append(wrap);
}

function buildPlanetList(container) {
  const sc = container.scrollTop;
  container.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'list-head';
  head.textContent = 'Cuerpos (' + bodies.length + ') · ordenados por masa · pulsa para seguir en el mapa';
  container.append(head);
  const top = bodies.filter(b => !b.moonOf || !bodies.includes(b.moonOf))
                    .sort((a, b) => b.mass - a.mass);
  if (!top.length) {
    const z = document.createElement('div');
    z.className = 'empty';
    z.textContent = 'Sin cuerpos en órbita: usa el botón Dibujar para crear uno.';
    container.append(z);
  } else {
    for (const b of top) renderTree(container, b, 0);
  }
  container.scrollTop = sc;
}

/* =========================================================
   REGISTRO
   ========================================================= */
function downloadLog() {
  const text = systemLog
    .map(e => '[' + e.t + '] (' + e.type + ') ' + e.title + ' — ' + e.detail)
    .join('\n');
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'registro-sistema-orbitas.txt';
  a.click();
  URL.revokeObjectURL(a.href);
}

function buildLog(container) {
  const sc = container.scrollTop;
  container.innerHTML = '';
  const dl = document.createElement('div');
  dl.className = 'btnrow';
  dl.style.marginBottom = '12px';
  const b = document.createElement('button');
  b.className = 'ghost';
  b.textContent = '⬇ Descargar registro (.txt)';
  b.addEventListener('click', downloadLog);
  dl.append(b);
  container.append(dl);
  if (!systemLog.length) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.textContent = 'Sin eventos todavía.';
    container.append(e);
    container.scrollTop = sc;
    return;
  }
  for (const ev of [...systemLog].reverse()) {
    const row = document.createElement('div');
    row.className = 'log-entry';
    const ic = document.createElement('div');
    ic.className = 'icon';
    ic.textContent = TYPE_ICON[ev.type] || '•';
    const txt = document.createElement('div');
    const when = document.createElement('div');
    when.className = 'when';
    when.textContent = ev.t + ' · ' + ev.type;
    const what = document.createElement('div');
    what.className = 'what';
    what.textContent = ev.title;
    txt.append(when, what);
    if (ev.detail) {
      const det = document.createElement('div');
      det.className = 'detail';
      det.textContent = ev.detail;
      txt.append(det);
    }
    row.append(ic, txt);
    container.append(row);
  }
  container.scrollTop = sc;
}

/* =========================================================
   FICHA DEL SELECCIONADO
   ========================================================= */
function fmt(n, d = 1) { return n.toFixed(d); }

function updateInfo() {
  if (!selected || !bodies.includes(selected)) {
    selected = null;
    dataWindow.classList.remove('open');
    return;
  }
  dataWindow.classList.add('open');
  const p = selected;
  document.getElementById('dwName').textContent =
    TIER[bodyTier(p)].icon + ' ' + p.name;
  const mu = G * star.mass;
  const r = Math.hypot(p.x, p.y);
  const v2 = p.vx * p.vx + p.vy * p.vy;
  const speed = Math.sqrt(v2);
  const E = v2 / 2 - mu / Math.max(r, 1);
  const h = Math.abs(p.x * p.vy - p.y * p.vx);
  const ecc = Math.sqrt(Math.max(0, 1 + 2 * E * h * h / (mu * mu)));

  document.getElementById('selMass').textContent = fmt(p.mass, 2) + ' u';
  document.getElementById('selRadius').textContent = fmt(p.radius, 1) + ' px';
  document.getElementById('selPos').textContent = fmt(p.x) + ', ' + fmt(p.y);
  document.getElementById('selVel').textContent = fmt(p.vx) + ', ' + fmt(p.vy);

  const s = p.stat || newStat();
  document.getElementById('selSpeed').textContent = fmt(speed) + ' px/s';
  document.getElementById('selSpAvg').textContent = s.n > 1 ? fmt(s.spAvg) + ' px/s' : '—';
  document.getElementById('selSpMax').textContent = s.n > 1 ? fmt(s.spMax) + ' px/s' : '—';
  document.getElementById('selSpMin').textContent = s.n > 1 ? fmt(s.spMin) + ' px/s' : '—';

  document.getElementById('selDist').textContent = fmt(r) + ' px';
  document.getElementById('selDAvg').textContent = s.n > 1 ? fmt(s.dAvg) + ' px' : '—';
  document.getElementById('selDMax').textContent = s.n > 1 ? fmt(s.dMax) + ' px' : '—';
  document.getElementById('selDMin').textContent = s.n > 1 ? fmt(s.dMin) + ' px' : '—';

  document.getElementById('selEcc').textContent = fmt(ecc, 3);
  document.getElementById('selRevStar').textContent = (p.revStar || 0) + ' vueltas';
  document.getElementById('selRevParent').textContent = p.moonOf
    ? (p.revParent || 0) + ' vueltas a ' + p.moonOf.name
    : '— (no tiene planeta madre)';

  let state;
  if (r < star.radius + p.radius + 20) state = 'Cayendo o chocando contra la estrella';
  else if (E < 0 && ecc < 0.985) state = 'Órbita elíptica ligada a la estrella';
  else if (E < 0) state = 'Órbita muy excéntrica (elipse alargada)';
  else state = 'Trayectoria de escape (hiperbólica/parabólica)';
  document.getElementById('selState').textContent = state;
}

document.getElementById('dwClose').addEventListener('click', () => {
  selected = null; followTarget = null;
  dataWindow.classList.remove('open');
});

/* =========================================================
   HUD
   ========================================================= */
function refreshSize() {
  document.getElementById('sizeVal').textContent = newRadius;
  document.getElementById('massVal').textContent = (Math.round(massOf(newRadius) * 10) / 10).toFixed(1);
}
function refreshZoom() {
  document.getElementById('zoomVal').textContent = cam.zoom.toFixed(2);
}

document.getElementById('btnZoomIn').addEventListener('click', () => {
  cam.zoom = Math.min(CFG.zoomMax, cam.zoom * 1.3); refreshZoom();
});
document.getElementById('btnZoomOut').addEventListener('click', () => {
  cam.zoom = Math.max(CFG.zoomMin, cam.zoom / 1.3); refreshZoom();
});
document.getElementById('btnCenter').addEventListener('click', () => {
  cam.x = 0; cam.y = 0; refreshZoom();
});

/* ---------------- Capas ---------------- */
function bindLayer(id, key) {
  const el = document.getElementById(id);
  el.addEventListener('click', () => {
    layers[key] = !layers[key];
    el.classList.toggle('active', layers[key]);
  });
}
bindLayer('lyTrails', 'trails');
bindLayer('lyArrows', 'arrows');
bindLayer('lyPredict', 'predict');
bindLayer('lyFlare', 'flare');
bindLayer('lyBoundary', 'boundary');

/* ---------------- Herramientas ---------------- */
function setMode(m) {
  mode = m;
  document.getElementById('btnCreate').classList.toggle('active', m === 'create');
  document.getElementById('btnOrbit').classList.toggle('active', m === 'orbital');
  document.getElementById('btnSelect').classList.toggle('active', m === 'select');
  canvas.style.cursor = m === 'select' ? 'crosshair' : 'default';
  if (m !== 'select') { selected = null; dataWindow.classList.remove('open'); }
}
document.getElementById('btnCreate').addEventListener('click', () => setMode('create'));
document.getElementById('btnOrbit').addEventListener('click', () => setMode('orbital'));
document.getElementById('btnSelect').addEventListener('click', () => setMode(mode === 'select' ? 'create' : 'select'));

/* ---------------- Botones de ventanas ---------------- */
document.getElementById('btnHelp').addEventListener('click', () => openWindow('info'));
document.getElementById('btnSys').addEventListener('click', () => openWindow('system'));
document.getElementById('btnList').addEventListener('click', () => openWindow('planets'));
document.getElementById('btnLog').addEventListener('click', () => openWindow('log'));
document.getElementById('btnSettings').addEventListener('click', () => openWindow('settings'));

/* ---------------- Pausa, velocidad, reset ---------------- */
function togglePause() {
  paused = !paused;
  accumulator = 0;
  last = performance.now();
  document.getElementById('btnPause').textContent = paused ? '▶ Reanudar' : '⏸ Pausa';
}
document.getElementById('btnPause').addEventListener('click', togglePause);

function setSpeed(s) {
  timeScale = s;
  const map = { 1: 'btnSpeed1', 2: 'btnSpeed2', 4: 'btnSpeed4' };
  for (const v of [1, 2, 4]) document.getElementById(map[v]).classList.toggle('active', v === s);
}
document.getElementById('btnSpeed1').addEventListener('click', () => setSpeed(1));
document.getElementById('btnSpeed2').addEventListener('click', () => setSpeed(2));
document.getElementById('btnSpeed4').addEventListener('click', () => setSpeed(4));



document.getElementById('btnReset').addEventListener('click', () => {
  accumulator = 0; predictionCache = null;
  bodies = []; paused = false; selected = null; followTarget = null;
  asteroidSeq = 0; usedNames.clear(); usedMoon.clear();
  logEvent('reinicio', 'Simulación reiniciada', 'sistema inicial del modo recreado');
  document.getElementById('btnPause').textContent = '⏸ Pausa';
  dataWindow.classList.remove('open');
  seedCurrentMode();
});
document.getElementById('btnClear').addEventListener('click', () => {
  accumulator = 0; predictionCache = null;
  bodies = []; selected = null; followTarget = null;
  dataWindow.classList.remove('open');
});

/* ---------------- Planeta de demostración ---------------- */
function seedDemo() {
  const r = 180 * DIST_SCALE;
  const v = Math.sqrt(G * star.mass / r);
  const p = makePlanet(r, 0, 0, v, massOf(32), PALETTES[2]);
  bodies.push(p);
  logEvent('inicio', 'Planeta de demostración ' + p.name + ' creado',
    'masa ' + p.mass.toFixed(1) + ' u · radio ' + p.radius.toFixed(1) + ' px');
}

/* ---------------- Bucle principal ---------------- */
let last = performance.now();
let accumulator = 0;
let listFrame = 0, logFrame = 0;
function loop(t) {
  const elapsed = Math.max(0, Math.min((t - last) / 1000, 0.25));
  last = t;
  try {
    if (paused || document.body.classList.contains('title-screen') || !document.getElementById('pauseMenu').hidden) accumulator = 0;
    else {
      accumulator = Math.min(accumulator + elapsed * timeScale, 16 * PHYSICS_DT);
      while (accumulator + 1e-10 >= PHYSICS_DT) {
        accumulator -= PHYSICS_DT;
        updateFlares(PHYSICS_DT);
        update(PHYSICS_DT);
      }
    }
  } catch (err) {
    console.error('Error de simulación:', err);
    try { logEvent('aviso', 'Frame de simulación omitido', String(err && err.message || err)); } catch (e) {}
  }
  if (followTarget && bodies.includes(followTarget)) {
    const blend = 1 - Math.pow(0.88, elapsed * 60);
    cam.x += (followTarget.x - cam.x) * blend;
    cam.y += (followTarget.y - cam.y) * blend;
  } else {
    followTarget = null;
  }
  // La cámara nunca puede quedar en NaN (haría la vista negra y parecería bloqueada)
  if (!Number.isFinite(cam.x) || !Number.isFinite(cam.y)) { cam.x = 0; cam.y = 0; }
  if (!Number.isFinite(cam.zoom) || cam.zoom <= 0) cam.zoom = 0.095;
  try { draw(t); } catch (err) { console.error('Error de dibujo:', err); }
  try { updateInfo(); } catch (err) { console.error('Error de ficha:', err); }
  if (currentWindowKey === 'planets' && (++listFrame % 30 === 0)) renderWindow();
  if (currentWindowKey === 'system' && (++listFrame % 20 === 0)) renderWindow();
  if (currentWindowKey === 'log' && (++logFrame % 30 === 0)) renderWindow();
  document.getElementById('bodyVal').textContent = bodies.length;
  requestAnimationFrame(loop);
}

refreshSize();
refreshZoom();
requestAnimationFrame(loop);