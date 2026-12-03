'use strict';
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;
function resize() { W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight; }
window.addEventListener('resize', resize);
resize();

const TAU = Math.PI * 2;

// Física. Las distancias espaciales están ×30; los radios de los planetas son
// visuales (no a escala con su masa). G se ajusta para conservar las órbitas.
const DIST_SCALE = 30;
const G = 500 * DIST_SCALE * DIST_SCALE;
const SOFT = 20;
const MAX_BODIES = 240;
const SPEED_SCALE = 0.25 * Math.sqrt(DIST_SCALE);
const KILL_DIST = 2200 * DIST_SCALE;

// Capas de visualización activables/ocultables
const layers = { trails: true, arrows: true, predict: true, flare: true };

// Cámara
const cam = { x: 0, y: 0, zoom: 0.095 };
const MIN_ZOOM = 0.08, MAX_ZOOM = 4;
let followTarget = null;        // cuerpo que la cámara sigue desde la lista

// Estrella central: misma ley de gravedad que los demás cuerpos (F = G·m/d²).
// Masa moderada para que un planeta pequeño pero CERCANO pueda dominar sobre ella.
const star = { x: 0, y: 0, mass: 900, radius: 30, isStar: true };

let bodies = [];
let paused = false;
let timeScale = 2;             // velocidad de simulación: 1×, 2× o 4×
let mode = 'create';          // 'create' | 'select'
let selected = null;

// Registro histórico del sistema (depuración): eventos importantes con hora
const systemLog = [];
function logEvent(type, title, detail) {
  systemLog.push({ t: new Date().toLocaleTimeString('es-ES'), type, title, detail: detail || '' });
  if (systemLog.length > 400) systemLog.shift();
}

// Avisos emergentes centrales
let lastNotify = 0;
function notify(title, sub) {
  logEvent('aviso', title, sub);
  const now = performance.now();
  if (now - lastNotify < 1200) return;   // evita ráfagas de muchas notificaciones juntas
  lastNotify = now;
  const wrap = document.getElementById('toastWrap');
  wrap.innerHTML = '';                    // solo una notificación visible a la vez, arriba del todo
  const t = document.createElement('div');
  t.className = 'toast';
  const h = document.createElement('h4'); h.textContent = title;
  const p = document.createElement('p'); p.textContent = sub;
  const x = document.createElement('button'); x.className = 'x'; x.textContent = '✕';
  x.addEventListener('click', () => t.remove());
  t.append(h, p, x);
  wrap.append(t);
  setTimeout(() => { t.style.transition = 'opacity .4s'; t.style.opacity = '0'; }, 6500);
  setTimeout(() => { if (t.parentNode) t.remove(); }, 7000);
}

// Entrada
let mx = 0, my = 0;
let dragging = false;
const ds = { x: 0, y: 0 };
const de = { x: 0, y: 0 };
let panning = false;
const ps = { x: 0, y: 0, cx: 0, cy: 0 };

let newRadius = 6;
const MIN_R = 3, MAX_R = 25;

// Paletas grises con textura de planeta
const PALETTES = [
  { base: '#8d8d89', hi: '#c2c2bb', shadow: '#484846', crater: '#6b6b67' },
  { base: '#98938b', hi: '#c8c2b5', shadow: '#555049', crater: '#787269' },
  { base: '#83868c', hi: '#b2b6bd', shadow: '#43464c', crater: '#63666c' },
  { base: '#9c958a', hi: '#cfc7b8', shadow: '#595247', crater: '#7b7468' },
  { base: '#7f8285', hi: '#aeb2b5', shadow: '#404346', crater: '#5f6265' }
];

function massOf(r) { return (r / 6) * (r / 6); }
function radiusOf(m) { return 6 * Math.sqrt(Math.max(m, 0.04)); }

/* Nombres: asteroides numerados por tamaño pequeño; nombres de planeta para los grandes */
let asteroidSeq = 0;
const usedNames = new Set();
function assignName(mass, radius) {
  if (radius < 8) { asteroidSeq++; return 'Asteroide ' + asteroidSeq; }
  let name;
  let guard = 0;
  do { name = PLANET_NAMES[(Math.random() * PLANET_NAMES.length) | 0]; guard++; }
  while (usedNames.has(name) && guard < 40);
  usedNames.add(name);
  return name;
}
/* Nombres propios para lunas (no se concatenan "Luna de Luna de...") */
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

/* ---------------- Eventos ---------------- */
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
    panning = true;
    followTarget = null;          // arrastrar la vista manualmente cancela el seguimiento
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
    selected = best;
    followTarget = best;
    if (best) { cam.x = best.x; cam.y = best.y; }
    return;
  }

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
    // Botón derecho + rueda: zoom centrado en el cursor
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const before = s2w(mx, my);
    cam.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * factor));
    cam.x = before.x - (mx - W / 2) / cam.zoom;
    cam.y = before.y - (my - H / 2) / cam.zoom;
    refreshZoom();
  } else {
    newRadius = Math.max(MIN_R, Math.min(MAX_R, newRadius + (e.deltaY < 0 ? 1 : -1)));
    refreshSize();
  }
}, { passive: false });

/* ---------------- Creación de cuerpos ---------------- */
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

// Conteo de vueltas completas: alrededor de la estrella y de su planeta madre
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
  const p = makePlanet(
    s.x, s.y,
    (e.x - s.x) * SPEED_SCALE, (e.y - s.y) * SPEED_SCALE,
    massOf(newRadius)
  );
  bodies.push(p);
  logEvent('creación', p.name + ' creado por el usuario',
    (p.radius >= 8 ? 'Planeta' : 'Asteroide') + ' · masa ' + p.mass.toFixed(1) + ' u · radio ' + p.radius.toFixed(1) + ' px');
  if (p.radius >= 8) {
    notify('Planeta ' + p.name,
      'Cuerpo dibujado · masa ' + p.mass.toFixed(1) + ' u · radio ' + p.radius.toFixed(1) + ' px');
  }
}

/* ---------------- Colisiones: fusión siempre (suma de masas) ---------------- */
function mergeBodies(a, b) {
  const m = a.mass + b.mass;
  const big = a.mass >= b.mass ? a : b;
  const p = makePlanet(
    big.x, big.y,
    (a.vx * a.mass + b.vx * b.mass) / m,
    (a.vy * a.mass + b.vy * b.mass) / m,
    m, big.pal
  );
  p.seed = big.seed;
  p.rot = big.rot;
  p.rotV = big.rotV;
  p.name = big.name;               // conserva el nombre del cuerpo mayor
  p.stat = big.stat || newStat(); // conserva el historial del cuerpo mayor
  return p;
}

// ¿Tiene el hijo una órbita ligada alrededor del padre (mutua, no respecto a la estrella)?
function orbitsAround(parent, child) {
  const dx = child.x - parent.x, dy = child.y - parent.y;
  const d = Math.hypot(dx, dy) || 1;
  const vx = child.vx - (parent.vx || 0), vy = child.vy - (parent.vy || 0);
  const mu = G * parent.mass;
  return (vx * vx + vy * vy) / 2 - mu / d < 0;
}

// Esfera de Hill: región donde el planeta domina frente a la marea de la estrella
function hillRadius(parent) {
  const a = Math.hypot(parent.x - star.x, parent.y - star.y) || 1;
  return a * Math.cbrt(parent.mass / (3 * star.mass));
}

/* ---------------- Física ---------------- */
function applyGravity(o, p) {
  const dx = o.x - p.x, dy = o.y - p.y;
  const d = Math.hypot(dx, dy) || 0.001;
  const sd = Math.max(d, SOFT);
  const a = G * o.mass / (sd * sd);
  p.ax += a * dx / sd;
  p.ay += a * dy / sd;
}

// Llamarada solar: recorta la velocidad radial (baja la excentricidad) y da un
// empujón suave a los cuerpos muy cercanos. Cerca y pequeño = efecto fuerte;
// lejos y grande = efecto débil pero no nulo.
function flareInfluence(p, strength) {
  // Las lunas orbitan a un planeta: la llamarada solar no debe erosionar su órbita
  if (p.moonOf) return;
  strength = strength || 1;
  const dx = p.x - star.x, dy = p.y - star.y;
  const r = Math.hypot(dx, dy) || 1;
  const ux = dx / r, uy = dy / r;
  const vr = p.vx * ux + p.vy * uy;
  const massFactor = Math.min(1, 6 / p.mass);
  const near = Math.max(0, 1 - r / (1200 * DIST_SCALE));
  const far = Math.max(0, 1 - r / (3500 * DIST_SCALE));
  const distFactor = (0.55 * near + 0.12 * far) * strength;
  const damp = 0.45 * massFactor * distFactor;
  // Recorta la velocidad radial: la órbita se acerca a circular
  p.vx -= ux * vr * damp;
  p.vy -= uy * vr * damp;
  // Empujón suave hacia afuera, solo muy cerca y sobre todo en cuerpos pequeños
  const nearPush = Math.max(0, 1 - r / (500 * DIST_SCALE));
  const push = 4 * nearPush * massFactor * strength;
  p.vx += ux * push;
  p.vy += uy * push;
}

// Pulso de un planeta al absorber masa: reduce la excentricidad de la órbita de sus lunas
function dampMoon(moon, parent) {
  const dx = moon.x - parent.x, dy = moon.y - parent.y;
  const r = Math.hypot(dx, dy) || 1;
  const ux = dx / r, uy = dy / r;
  const rvx = moon.vx - (parent.vx || 0), rvy = moon.vy - (parent.vy || 0);
  const vr = rvx * ux + rvy * uy;
  const damp = 0.35 * Math.min(1, 6 / moon.mass);
  moon.vx -= ux * vr * damp;
  moon.vy -= uy * vr * damp;
}

let flares = [];
let pulseTimer = 2.5;          // temporizador de pulsos aleatorios de la estrella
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

function update(dt) {
  if (paused) return;

  // Colisiones entre planetas
  const dead = new Set();
  const kept = [];
  let flareTriggered = false, flareStrength = 0;
  for (let i = 0; i < bodies.length; i++) {
    if (dead.has(i)) continue;
    const a = bodies[i];
    if (!a.moonOf && Math.hypot(a.x - star.x, a.y - star.y) < star.radius + a.radius) {
      dead.add(i);
      star.mass += a.mass;            // el sol absorbe la masa del cuerpo
      logEvent('impacto solar', a.name + ' absorbido por la estrella',
        'masa añadida ' + a.mass.toFixed(1) + ' u');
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
      // Satélite en órbita: solo se fusiona al tocar el núcleo (50% del radio del padre);
      // si no hay órbita ligada, choca por contacto visual (suma de radios).
      const collides = orbitsAround(parent, child)
        ? d < 0.5 * parent.radius
        : d < a.radius + b.radius;
      if (collides) {
        const m = mergeBodies(a, b);
        kept.push(m);
        // Las lunas del padre pasan al cuerpo fusionado
        for (const o of bodies) if (o.moonOf === parent) o.moonOf = m;
        const moons = bodies.filter(o => o.moonOf === m);
        if (moons.length) {
          spawnFlare(m.x, m.y, 0.7);
          for (const moon of moons) dampMoon(moon, m);
          logEvent('pulso planetario', m.name + ' emite un pulso al absorber masa',
            'amortigua la órbita de ' + moons.length + ' luna(s)');
        }
        notify(parent.name + ' se ha fusionado con ' + child.name,
          parent.name + ': ' + parent.mass.toFixed(1) + ' u  +  ' +
          child.name + ': ' + child.mass.toFixed(1) + ' u  →  masa total ' +
          m.mass.toFixed(1) + ' u');
        dead.add(i); dead.add(j); hit = true; break;
      }
    }
    if (!hit) kept.push(a);
  }
  bodies = kept;
  // Si el padre de una luna fue fusionado, se libera la referencia
  const alive = new Set(bodies);
  for (const b of bodies) if (b.moonOf && !alive.has(b.moonOf)) b.moonOf = null;

  // Llamarada por impacto: más potente que un pulso aleatorio
  if (flareTriggered) {
    const strength = Math.min(2.2, 0.8 + flareStrength / 6);
    spawnFlare(star.x, star.y, strength);
    for (const b of bodies) flareInfluence(b, 1.4);
    flareTriggered = false;
    flareStrength = 0;
  }

  // Pulsos aleatorios de la estrella aunque no caiga ningún cuerpo
  pulseTimer -= dt;
  if (pulseTimer <= 0) {
    pulseTimer = 3.5 + Math.random() * 5.5;
    spawnFlare(star.x, star.y, 0.5 + Math.random() * 1.2);
    for (const b of bodies) flareInfluence(b, 1);
  }

  // Movimiento con subpasos: la integración es más estable y evita que las
  // órbitas (sobre todo las lunas cercanas) se encojan por efecto numérico a 2×/4×
  const sub = Math.max(1, Math.round(timeScale));
  const sdt = dt / sub;
  for (let s = 0; s < sub; s++) {
    for (let i = bodies.length - 1; i >= 0; i--) {
      const p = bodies[i];
      p.ax = 0; p.ay = 0;
      for (const o of bodies) { if (o !== p) applyGravity(o, p); }
      applyGravity(star, p);

      p.vx += p.ax * sdt;
      p.vy += p.ay * sdt;
      p.x += p.vx * sdt;
      p.y += p.vy * sdt;
    }
  }
  for (const p of bodies) {
    p.rot += p.rotV;
    trackStat(p);
    trackRevolutions(p);
  }

  // Borrado de cuerpos que se alejan demasiado
  for (let i = bodies.length - 1; i >= 0; i--) {
    const b = bodies[i];
    if (b.moonOf && bodies.includes(b.moonOf)) continue;   // las lunas siguen a su planeta
    if (Math.hypot(b.x - star.x, b.y - star.y) > KILL_DIST) {
      logEvent('escape', b.name + ' escapó del sistema',
        'distancia ' + Math.hypot(b.x, b.y).toFixed(0) + ' u · cuerpo borrado');
      bodies.splice(i, 1);
    }
  }

  if (bodies.length > MAX_BODIES) bodies.length = MAX_BODIES;

  // Control de estabilidad de lunas: integra la órbita relativa al padre (dos cuerpos),
  // sin el desgarro de la marea estelar. Conserva la excentricidad de la captura y
  // mantiene la distancia dentro de unos límites blandos (núcleo y esfera de Hill).
  for (const m of bodies) {
    if (!m.moonOf) continue;
    const p = m.moonOf;
    if (!bodies.includes(p)) { m.moonOf = null; continue; }
    const rH = hillRadius(p);
    const rMin = p.radius * 1.8;
    const rMax = 0.9 * rH;
    let dx = m.x - p.x, dy = m.y - p.y;
    let r = Math.hypot(dx, dy) || 1;
    // Si la dinámica principal lo expulsó, se reubica en una órbita segura dentro de la Hill
    if (r > rMax * 1.5) {
      const ang = Math.atan2(dy, dx);
      dx = Math.cos(ang) * rMax; dy = Math.sin(ang) * rMax;
      const vc = Math.sqrt(G * p.mass / rMax);
      m.vx = (p.vx || 0) + -Math.sin(ang) * vc;
      m.vy = (p.vy || 0) + Math.cos(ang) * vc;
      r = rMax;
    }
    let rvx = m.vx - (p.vx || 0), rvy = m.vy - (p.vy || 0);
    const sub = 4, h = dt / sub;
    for (let s = 0; s < sub; s++) {
      r = Math.hypot(dx, dy) || 1;
      const ux = dx / r, uy = dy / r;
      const a = G * p.mass / (r * r);
      rvx -= ux * a * h; rvy -= uy * a * h;
      dx += rvx * h; dy += rvy * h;
      r = Math.hypot(dx, dy) || 1;
      if (r > rMax) { const s2 = rMax / r; dx *= s2; dy *= s2; rvx *= 0.85; rvy *= 0.85; }
      else if (r < rMin) { const s2 = rMin / r; dx *= s2; dy *= s2; }
    }
    m.x = (p.x || 0) + dx; m.y = (p.y || 0) + dy;
    m.vx = (p.vx || 0) + rvx; m.vy = (p.vy || 0) + rvy;
  }

  // Captura de lunas: cuerpo ligado dentro de la esfera de Hill de otro planeta
  for (const c of bodies) {
    let parent = null, pd = Infinity;
    for (const p of bodies) {
      if (p === c) continue;
      if (!orbitsAround(p, c)) continue;
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < pd) { pd = d; parent = p; }
    }
    const rH = parent ? hillRadius(parent) : 0;
    if (parent && pd < 0.75 * rH) {
      c.bindCount = (c.bindCount || 0) + 1;
      if (c.bindCount >= 25 && !c.moonOf) {
        c.moonOf = parent;
        // Recorte de exceso de velocidad en la captura: conserva la dirección real
        // (la órbita puede ser elíptica) pero impide una energía que la expulsaría de la Hill.
        const rdx = c.x - parent.x, rdy = c.y - parent.y;
        const rr = Math.hypot(rdx, rdy) || 1;
        const rvc = Math.sqrt(G * parent.mass / rr);
        let rrx = c.vx - (parent.vx || 0), rry = c.vy - (parent.vy || 0);
        const rsp = Math.hypot(rrx, rry) || 1;
        if (rsp > 1.05 * rvc) {
          const s = 1.05 * rvc / rsp;
          c.vx = (parent.vx || 0) + rrx * s;
          c.vy = (parent.vy || 0) + rry * s;
        }
        c.name = moonName();
        logEvent('captura de luna', parent.name + ' tiene una luna: ' + c.name,
          'Satélite capturado · masa ' + c.mass.toFixed(1) + ' u · órbita dentro de la esfera de Hill con su excentricidad natural');
        notify(parent.name + ' tiene una luna: ' + c.name,
          'Satélite capturado · masa ' + c.mass.toFixed(1) + ' u · orbita a ' + parent.name);
      }
    } else {
      c.bindCount = 0;
      // Una luna ya capturada conserva su relación aunque se aleje temporalmente;
      // el control de estabilidad la devuelve a la esfera de Hill en lugar de liberarla.
    }
  }
}

/* ---------------- Dibujo ---------------- */
/* ---------------- Fondo de estrellas ---------------- */
const SKY = [];
(function initSky() {
  const palette = [
    [255, 255, 255],
    [198, 214, 255],
    [255, 228, 188],
    [226, 236, 255]
  ];
  for (let i = 0; i < 320; i++) {
    SKY.push({
      x: (hash(i * 1.31) - 0.5) * 12000,
      y: (hash(i * 2.77) - 0.5) * 12000,
      r: 0.4 + hash(i * 4.91) * 1.6,
      ph: hash(i * 6.13) * TAU,
      sp: 0.4 + hash(i * 8.71) * 1.2,
      c: palette[(hash(i * 9.97) * palette.length) | 0],
      big: hash(i * 11.23) > 0.92
    });
  }
})();

function drawStarfield(t) {
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(cam.zoom * 0.35, cam.zoom * 0.35);
  ctx.translate(-cam.x * 0.35, -cam.y * 0.35);
  // Nebulosas tenues de fondo
  const nebulas = [
    { x: -3200, y: -1800, r: 2800, c: '38,64,110' },
    { x: 3600, y: 2200, r: 3200, c: '30,58,96' }
  ];
  for (const n of nebulas) {
    const g = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
    g.addColorStop(0, 'rgba(' + n.c + ',0.10)');
    g.addColorStop(1, 'rgba(' + n.c + ',0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, TAU); ctx.fill();
  }
  // Estrellas con parpadeo y variación de color y tamaño
  for (const s of SKY) {
    const tw = 0.45 + 0.35 * Math.sin(t * 0.001 * s.sp + s.ph);
    const r = s.c[0], g = s.c[1], b = s.c[2];
    if (s.big) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * 3.2, 0, TAU);
      ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + b + ',' + (0.05 * tw) + ')';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, TAU);
    ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + b + ',' + Math.max(0.08, tw) + ')';
    ctx.fill();
  }
  ctx.restore();
}

function drawStar() {
  const g = ctx.createRadialGradient(star.x, star.y, 0, star.x, star.y, star.radius * 3.2);
  g.addColorStop(0, 'rgba(255,252,209,0.95)');
  g.addColorStop(0.25, 'rgba(255,215,106,0.85)');
  g.addColorStop(0.6, 'rgba(255,150,40,0.25)');
  g.addColorStop(1, 'rgba(255,150,40,0)');
  ctx.beginPath();
  ctx.arc(star.x, star.y, star.radius * 3.2, 0, TAU);
  ctx.fillStyle = g; ctx.fill();
  ctx.beginPath();
  ctx.arc(star.x, star.y, star.radius, 0, TAU);
  ctx.fillStyle = '#ffd76a'; ctx.fill();
  ctx.beginPath();
  ctx.arc(star.x - star.radius * 0.25, star.y - star.radius * 0.25, star.radius * 0.55, 0, TAU);
  ctx.fillStyle = '#fff3c4'; ctx.fill();
}

// Fuente dominante que atrae al cuerpo (la estrella o el planeta cercano)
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

// Elipse completa de la órbita (elementos keplerianos respecto al foco atractor)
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
  if (eps >= 0) return;                       // trayectoria de escape: sin elipse
  const h = dx * vy - dy * vx;
  const ex = (vy * h) / mu - dx / r;
  const ey = (-vx * h) / mu - dy / r;
  const e = Math.hypot(ex, ey);
  if (e >= 1) return;
  const a = -mu / (2 * eps);
  const omega = Math.atan2(ey, ex);
  const ell = a * (1 - e * e);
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
  ctx.strokeStyle = 'rgba(150,170,210,0.22)';
  ctx.lineWidth = 1 / cam.zoom;
  ctx.setLineDash([4 / cam.zoom, 4 / cam.zoom]);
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

  // Cráteres (solo si el cuerpo tiene tamaño suficiente)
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

  // Luz y sombra
  const g = ctx.createRadialGradient(-r * 0.4, -r * 0.4, r * 0.1, 0, 0, r);
  g.addColorStop(0, pal.hi);
  g.addColorStop(0.45, 'rgba(0,0,0,0)');
  g.addColorStop(1, pal.shadow);
  ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU);
  ctx.fillStyle = g; ctx.fill();

  ctx.restore();

  // Flecha de velocidad (capa opcional)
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
  // Línea radial a la estrella
  ctx.beginPath();
  ctx.moveTo(star.x, star.y); ctx.lineTo(p.x, p.y);
  ctx.strokeStyle = 'rgba(255,215,106,0.25)';
  ctx.lineWidth = 1 / cam.zoom;
  ctx.setLineDash([6 / cam.zoom, 5 / cam.zoom]);
  ctx.stroke();
  ctx.setLineDash([]);
  // Anillo de selección
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.radius + 7 / cam.zoom, 0, TAU);
  ctx.strokeStyle = 'rgba(255,215,106,0.9)';
  ctx.lineWidth = 1.6 / cam.zoom;
  ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]);
  ctx.stroke();
  ctx.setLineDash([]);
  // Etiqueta con el nombre del cuerpo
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

function predictOrbit(x, y, vx, vy) {
  const pts = [];
  let px = x, py = y, pvx = vx, pvy = vy;
  const dt = 1 / 30;
  // Trazo más largo cuanto más lejos de la estrella (periodo orbital mayor)
  const r0 = Math.hypot(x - star.x, y - star.y) || 1;
  const steps = Math.max(260, Math.min(4200, Math.round(600 * Math.pow(r0 / (280 * DIST_SCALE), 1.5))));
  for (let i = 0; i < steps; i++) {
    let ax = 0, ay = 0;
    let dx = star.x - px, dy = star.y - py;
    let d = Math.hypot(dx, dy) || 0.001;
    let sd = Math.max(d, SOFT);
    let a = G * star.mass / (sd * sd);
    ax += a * dx / sd; ay += a * dy / sd;
    for (const b of bodies) {
      dx = b.x - px; dy = b.y - py;
      d = Math.hypot(dx, dy) || 0.001;
      sd = Math.max(d, SOFT);
      a = G * b.mass / (sd * sd);
      ax += a * dx / sd; ay += a * dy / sd;
    }
    pvx += ax * dt; pvy += ay * dt;
    px += pvx * dt; py += pvy * dt;
    pts.push({ x: px, y: py });
    if (Math.hypot(px - star.x, py - star.y) < star.radius + 3) break;
    if (Math.hypot(px - star.x, py - star.y) > KILL_DIST) break;
  }
  return pts;
}

function drawDragArrow() {
  if (!dragging || mode !== 'create') return;
  const s = s2w(ds.x, ds.y), e = s2w(de.x, de.y);
  const r = newRadius / cam.zoom;

  // Curva de la órbita prevista por la gravedad
  const pvx = (e.x - s.x) * SPEED_SCALE, pvy = (e.y - s.y) * SPEED_SCALE;
  const pts = predictOrbit(s.x, s.y, pvx, pvy);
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

function draw(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#05060f';
  ctx.fillRect(0, 0, W, H);
  drawStarfield(t || 0);

  ctx.setTransform(cam.zoom, 0, 0, cam.zoom, W / 2 - cam.x * cam.zoom, H / 2 - cam.y * cam.zoom);
  drawStar();
  if (layers.flare) for (const f of flares) drawFlare(f);
  for (const b of bodies) drawOrbitEllipse(b);
  for (const b of bodies) drawPlanet(b);
  drawSelection();
  drawDragArrow();

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawPreviewRing();
}

/* ---------------- Panel de datos del cuerpo seleccionado ---------------- */
function fmt(n, d = 1) { return n.toFixed(d); }

function updateInfo() {
  const panel = document.getElementById('infoPanel');
  if (!selected || !bodies.includes(selected)) { selected = null; panel.style.display = 'none'; return; }
  panel.style.display = 'block';
  const p = selected;
  document.getElementById('selName').textContent = p.name || '—';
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

/* ---------------- HUD y botones ---------------- */
function refreshSize() {
  document.getElementById('sizeVal').textContent = newRadius;
  document.getElementById('massVal').textContent = (Math.round(massOf(newRadius) * 10) / 10).toFixed(1);
}
function refreshZoom() {
  document.getElementById('zoomVal').textContent = cam.zoom.toFixed(2);
}

document.getElementById('btnZoomIn').addEventListener('click', () => {
  cam.zoom = Math.min(MAX_ZOOM, cam.zoom * 1.3); refreshZoom();
});
document.getElementById('btnZoomOut').addEventListener('click', () => {
  cam.zoom = Math.max(MIN_ZOOM, cam.zoom / 1.3); refreshZoom();
});
document.getElementById('btnCenter').addEventListener('click', () => {
  cam.x = 0; cam.y = 0; refreshZoom();
});

/* ---- Panel izquierdo: capas e información ---- */
const LEFT_INFO = {
  help: { t: 'Cómo jugar', h:
    '<b>Dibujar:</b> con el botón Dibujar activo, mantén el clic izquierdo y arrastra: el punto es la posición y la flecha, la velocidad. Suelta para crear el cuerpo.<br><b>Tamaño:</b> gira la rueda del ratón para cambiar el tamaño del próximo cuerpo (se previsualiza con un círculo punteado).<br><b>Vista:</b> botón derecho + rueda = zoom alrededor del cursor; botón derecho arrastrando = desplazar la vista.<br><b>Seleccionar:</b> activa Seleccionar y pulsa un cuerpo para ver sus datos orbitales.<br><b>Pausa:</b> puedes dibujar cuerpos aunque la simulación esté detenida.' },
  sys: { t: 'Resumen del sistema', h:
    '<b>Gravedad:</b> F = G·m/d² entre todos los cuerpos; un cuerpo pequeño pero cercano atrae más que uno grande y lejano, de modo que puede formar lunas.<br><b>Colisiones:</b> al chocar, ambos cuerpos se fusionan y suman masa y momento (nunca se fragmentan). Un satélite que orbita a un planeta solo se fusiona si llega a su núcleo (el 50% de su radio), no por rozar su superficie.<br><b>Estrella:</b> absorbe los cuerpos que chocan con ella y emite llamaradas; también emite pulsos aleatorios. Las llamaradas empujan suavemente los cuerpos cercanos y reducen la excentricidad (más en pequeños/cercanos, menos en grandes/lejanos).<br><b>Nombres:</b> los cuerpos pequeños son asteroides numerados; los grandes son planetas con nombre.<br><b>Distancia:</b> las distancias espaciales están ×15; los radios son visuales, no a escala. Los cuerpos que escapan demasiado lejos se borran solos.' },
  trails: { t: 'Líneas de órbita', h: 'Muestra la elipse (o círculo) completa de cada cuerpo alrededor de su atraedor: la estrella o, si está muy cerca, el planeta que lo domina. Las trayectorias de escape no dibujan elipse.' },
  arrows: { t: 'Vectores de velocidad', h: 'Flecha en cada cuerpo que apunta en su dirección de movimiento; su longitud representa la velocidad actual.' },
  predict: { t: 'Órbita prevista', h: 'Mientras arrastras para dibujar, el trazo discontinuo anticipa la órbita resultante. Es más largo cuanto más lejos de la estrella se dibuja.' },
  flare: { t: 'Llamaradas solares', h: 'Pulsos naranjas de la estrella: aleatorios de forma continua y más potentes al absorber un cuerpo que cae contra ella.' }
};
function showLeftInfo(key) {
  const c = LEFT_INFO[key];
  const box = document.getElementById('leftInfo');
  if (!c || !box) return;
  box.innerHTML = '<h3>' + c.t + '</h3>' + c.h;
}
function bindLayer(id, key, infoKey) {
  const el = document.getElementById(id);
  el.addEventListener('click', () => {
    layers[key] = !layers[key];
    el.classList.toggle('active', layers[key]);
    showLeftInfo(infoKey);
  });
}
bindLayer('lyTrails', 'trails', 'trails');
bindLayer('lyArrows', 'arrows', 'arrows');
bindLayer('lyPredict', 'predict', 'predict');
bindLayer('lyFlare', 'flare', 'flare');
document.getElementById('btnHelp').addEventListener('click', () => showLeftInfo('help'));
document.getElementById('btnSys').addEventListener('click', () => showLeftInfo('sys'));

/* ---- Panel derecho: herramientas ---- */
function setMode(m) {
  mode = m;
  document.getElementById('btnCreate').classList.toggle('active', m === 'create');
  document.getElementById('btnSelect').classList.toggle('active', m === 'select');
  canvas.style.cursor = m === 'select' ? 'crosshair' : 'default';
  if (m !== 'select') selected = null;
}
document.getElementById('btnCreate').addEventListener('click', () => setMode('create'));
document.getElementById('btnSelect').addEventListener('click', () => setMode(mode === 'select' ? 'create' : 'select'));

let bodyListOpen = false;
document.getElementById('btnList').addEventListener('click', e => {
  bodyListOpen = !bodyListOpen;
  e.target.classList.toggle('active', bodyListOpen);
  document.getElementById('bodyList').style.display = bodyListOpen ? 'block' : 'none';
  if (bodyListOpen) refreshBodyList();
});
function refreshBodyList() {
  const box = document.getElementById('bodyList');
  if (!bodyListOpen) return;
  const sorted = [...bodies].sort((a, b) => b.mass - a.mass);
  box.innerHTML = '';
  const h = document.createElement('h3');
  h.textContent = 'Cuerpos (' + sorted.length + ') · mayor a menor';
  box.append(h);
  if (!sorted.length) {
    const z = document.createElement('div');
    z.textContent = 'Sin cuerpos: usa el botón Dibujar para crear uno.';
    box.append(z);
    return;
  }
  const fmt = (v, n) => (n > 1 ? v.toFixed(1) : '—');
  for (const b of sorted) {
    const row = document.createElement('div');
    row.className = 'brow' + (selected === b ? ' sel' : '');
    const kind = b.moonOf ? 'Luna' : (b.radius >= 8 ? 'Planeta' : 'Asteroide');
    const name = document.createElement('b');
    name.textContent = b.name + ' · ' + kind;
    row.append(name);

    const m1 = document.createElement('span');
    m1.textContent = 'masa ' + b.mass.toFixed(1) + ' u · radio ' + b.radius.toFixed(1) + ' px';
    row.append(m1);

    const s = b.stat || { n: 0 };
    const m2 = document.createElement('span');
    m2.textContent = 'velocidad — media ' + fmt(s.spAvg, s.n) + ' · máx ' + fmt(s.spMax, s.n) + ' · mín ' + fmt(s.spMin, s.n);
    row.append(m2);

    const m3 = document.createElement('span');
    m3.textContent = 'distancia — media ' + fmt(s.dAvg, s.n) + ' · máx ' + fmt(s.dMax, s.n) + ' · mín ' + fmt(s.dMin, s.n);
    row.append(m3);

    const m5 = document.createElement('span');
    let revText = 'vueltas a la estrella: ' + (b.revStar || 0);
    if (b.moonOf) {
      revText += ' · a ' + b.moonOf.name + ': ' + (b.revParent || 0);
    }
    m5.textContent = revText;
    row.append(m5);

    const moons = bodies.filter(o => o.moonOf === b);
    if (moons.length) {
      const m4 = document.createElement('span');
      m4.textContent = 'Lunas: ' + moons.map(o => o.name).join(', ');
      row.append(m4);
    }

    row.addEventListener('click', () => { selected = b; followTarget = b; cam.x = b.x; cam.y = b.y; setMode('select'); refreshBodyList(); });
    box.append(row);
  }
}

/* ---- Registro histórico del sistema ---- */
let logOpen = false;
let logFrame = 0;
document.getElementById('btnLog').addEventListener('click', e => {
  logOpen = !logOpen;
  e.target.classList.toggle('active', logOpen);
  document.getElementById('logPanel').style.display = logOpen ? 'block' : 'none';
  if (logOpen) refreshLog();
});
function refreshLog() {
  const box = document.getElementById('logEntries');
  box.innerHTML = '';
  if (!systemLog.length) { box.textContent = 'Sin eventos todavía.'; return; }
  for (const e of [...systemLog].reverse()) {
    const row = document.createElement('div'); row.className = 'brow';
    const b = document.createElement('b'); b.textContent = '[' + e.t + '] ' + e.title;
    const s = document.createElement('span'); s.textContent = '(' + e.type + ') ' + e.detail;
    row.append(b, s); box.append(row);
  }
}
document.getElementById('btnLogDownload').addEventListener('click', () => {
  const text = systemLog.map(e => '[' + e.t + '] (' + e.type + ') ' + e.title + ' — ' + e.detail).join('\n');
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'registro-sistema-orbitas.txt';
  a.click();
  URL.revokeObjectURL(a.href);
});
function togglePause() {
  paused = !paused;
  const lbl = paused ? 'Reanudar' : 'Pausa';
  const lp = document.getElementById('btnPause');
  const bp = document.getElementById('btnPlayPause');
  if (lp) lp.textContent = lbl;
  if (bp) bp.textContent = lbl;
}
document.getElementById('btnPause').addEventListener('click', togglePause);
document.getElementById('btnPlayPause').addEventListener('click', togglePause);

function setSpeed(s) {
  timeScale = s;
  const map = { 1: 'btnSpeed1', 2: 'btnSpeed2', 4: 'btnSpeed4' };
  for (const v of [1, 2, 4]) {
    document.getElementById(map[v]).classList.toggle('active', v === s);
  }
}
document.getElementById('btnSpeed1').addEventListener('click', () => setSpeed(1));
document.getElementById('btnSpeed2').addEventListener('click', () => setSpeed(2));
document.getElementById('btnSpeed4').addEventListener('click', () => setSpeed(4));

window.addEventListener('keydown', e => {
  if (e.code === 'Space') { e.preventDefault(); togglePause(); }
});
document.getElementById('btnReset').addEventListener('click', () => {
  bodies = []; paused = false; selected = null; followTarget = null;
  asteroidSeq = 0; usedNames.clear(); usedMoon.clear();
  logEvent('reinicio', 'Simulación reiniciada', 'cuerpos borrados y planeta de demostración recreado');
  document.getElementById('btnPause').textContent = 'Pausa';
  const bp = document.getElementById('btnPlayPause');
  if (bp) bp.textContent = 'Pausa';
  seedDemo();
});
document.getElementById('btnClear').addEventListener('click', () => { bodies = []; selected = null; followTarget = null; });

/* ---------------- Planeta de demostración ---------------- */
function seedDemo() {
  const r = 180 * DIST_SCALE;
  const v = Math.sqrt(G * star.mass / r);
  // Planeta de demostración grande: radio ×4 (masa ×16 respecto al anterior)
  const p = makePlanet(r, 0, 0, v, massOf(32), PALETTES[2]);
  bodies.push(p);
  logEvent('inicio', 'Planeta de demostración ' + p.name + ' creado', 'masa ' + p.mass.toFixed(1) + ' u · radio ' + p.radius.toFixed(1) + ' px · órbita circular de ejemplo');
}

/* ---------------- Bucle principal ---------------- */
let last = performance.now();
function loop(t) {
  const dt = Math.min((t - last) / 1000, 0.033) * timeScale;
  last = t;
  updateFlares(dt);
  update(dt);
  // Seguimiento suave de la cámara hacia el cuerpo elegido en la lista
  if (followTarget && bodies.includes(followTarget)) {
    cam.x += (followTarget.x - cam.x) * 0.12;
    cam.y += (followTarget.y - cam.y) * 0.12;
  } else {
    followTarget = null;
  }
  draw(t);
  updateInfo();
  if (bodyListOpen) refreshBodyList();
  if (logOpen && ++logFrame % 15 === 0) refreshLog();
  document.getElementById('bodyVal').textContent = bodies.length;
  requestAnimationFrame(loop);
}

refreshSize();
refreshZoom();
showLeftInfo('help');
seedDemo();
requestAnimationFrame(loop);