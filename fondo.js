/* =========================================================
   FONDO DEL SIMULADOR (módulo independiente)
   Por el momento: STARS_ENABLED = false → gris oscuro con
   textura suave, sin estrellas.
   Para reactivar el cielo estrellado: pon STARS_ENABLED = true
   y en draw() (script.js) llama drawStarfield(t) en vez de
   drawBackground(t). El código antiguo queda guardado al final.
   ========================================================= */
let STARS_ENABLED = false;

let bgPattern = null;

function buildBackgroundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#0b0d15';
  g.fillRect(0, 0, 256, 256);

  // Grano muy sutil (textura de gris, sin estrellas)
  for (let i = 0; i < 1500; i++) {
    const x = Math.random() * 256, y = Math.random() * 256;
    const a = Math.random() * 0.05;
    g.fillStyle = Math.random() < 0.5
      ? 'rgba(150,165,205,' + a + ')'
      : 'rgba(22,26,40,' + (a * 1.5) + ')';
    g.fillRect(x, y, 1, 1);
  }
  // Manchas difusas que rompen el plano liso
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * 256, y = Math.random() * 256;
    const r = 30 + Math.random() * 70;
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, 'rgba(92,102,138,0.055)');
    rg.addColorStop(1, 'rgba(92,102,138,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  bgPattern = ctx.createPattern(c, 'repeat');
}

function drawBackground(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!bgPattern) buildBackgroundTexture();
  ctx.fillStyle = bgPattern;
  ctx.fillRect(0, 0, W, H);

  // Viñeta gris: algo más clara hacia el centro, oscura en los bordes
  const vg = ctx.createRadialGradient(
    W / 2, H / 2, Math.min(W, H) * 0.18,
    W / 2, H / 2, Math.max(W, H) * 0.75
  );
  vg.addColorStop(0, 'rgba(58,64,86,0.22)');
  vg.addColorStop(1, 'rgba(8,10,18,0.55)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

/* =========================================================
   CIELO ESTRELLADO (desactivado, listo para reactivarse)
   Copia del antiguo fondo en mosaico de pantalla.
   ========================================================= */
let SKY = [];
(function initSky() {
  const palette = [[255,255,255],[198,214,255],[255,228,188],[226,236,255]];
  for (let i = 0; i < 170; i++) {
    SKY.push({
      nx: (Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1 + 0.5,
      ny: (Math.sin(i * 269.5 + 183.3) * 28001.8384) % 1 + 0.5,
      r: 0.5 + ((Math.sin(i * 4.91) * 0.5 + 0.5) * 1.5),
      ph: (i * 0.7) % Math.PI * 2,
      sp: 0.4 + (i % 10) * 0.12,
      c: palette[i % palette.length],
      big: i % 11 === 0
    });
  }
})();

function drawStarfield(t) {
  const P = 0.22, T = 560;
  const ox = (((cam.x * P) % T) + T) % T;
  const oy = (((cam.y * P) % T) + T) % T;
  ctx.save();
  const cols = Math.ceil(W / T) + 2;
  const rows = Math.ceil(H / T) + 2;
  for (const s of SKY) {
    const tw = 0.45 + 0.35 * Math.sin(t * 0.001 * s.sp + s.ph);
    const r = s.c[0], g = s.c[1], b = s.c[2];
    for (let gx = -1; gx < cols; gx++) {
      for (let gy = -1; gy < rows; gy++) {
        const x = gx * T + s.nx * T - ox;
        const y = gy * T + s.ny * T - oy;
        ctx.beginPath();
        ctx.arc(x, y, s.r, 0, TAU);
        ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + b + ',' + Math.max(0.10, tw) + ')';
        ctx.fill();
      }
    }
  }
  ctx.restore();
}
