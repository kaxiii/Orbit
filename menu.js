'use strict';
const pauseMenu = document.getElementById('pauseMenu');
const onTitle = () => document.body.classList.contains('title-screen');
let busySave = false;
let savesFolder = null;
function menuStatus(message) { document.getElementById(onTitle() ? 'titleStatus' : 'pauseStatus').textContent = message; }
function resetClock() { accumulator = 0; last = performance.now(); dragging = panning = false; predictionCache = null; }
function closePause() { pauseMenu.hidden = true; resetClock(); }
function openPause() { pauseMenu.hidden = false; resetClock(); menuStatus(''); document.getElementById('resumeGame').focus(); }
function enterGame() { document.body.classList.remove('title-screen'); closePause(); refreshSize(); refreshZoom(); document.getElementById('bodyVal').textContent = bodies.length; }
function newGame() {
  closeWindow(); selected = followTarget = null; bodies = []; flares = []; pulseTimer = 2.5;
  Object.assign(star,{x:0,y:0,mass:900,radius:30,isStar:true});
  Object.assign(cam,{x:0,y:0,zoom:Math.max(CFG.zoomMin,Math.min(CFG.zoomMax,.095))});
  systemLog.length = 0; asteroidSeq = 0; usedNames.clear(); usedMoon.clear();
  paused = false; document.getElementById('btnPause').textContent = '⏸ Pausa';
  newRadius = 6; setSpeed(2); setMode('create'); seedDemo(); enterGame();
}
function snapshot() {
  return {format:'orbitas-save',version:1,savedAt:new Date().toISOString(),cfg:{...CFG},star:{...star},cam:{...cam},layers:{...layers},timeScale,paused,newRadius,mode,asteroidSeq,usedNames:[...usedNames],usedMoon:[...usedMoon],systemLog:[...systemLog],flares,pulseTimer,bodies:bodies.map(b=>({...b,moonOf:b.moonOf ? bodies.indexOf(b.moonOf) : -1}))};
}
function restore(s) {
  const valid = (v)=>typeof v==='number' && Number.isFinite(v);
  if (!s || s.format!=='orbitas-save' || s.version!==1 || !Array.isArray(s.bodies) || s.bodies.length>500) throw Error('Formato de partida no compatible.');
  if (!s.star || !['x','y','mass','radius'].every(k=>valid(s.star[k])) || s.star.mass<=0 || s.star.radius<=0) throw Error('Estrella inválida.');
  const config={...CFG_DEFAULTS};
  for(const k of Object.keys(config)) { const v=s.cfg?.[k]; if(typeof config[k]==='number' && valid(v) && v>=0 && v<=100000) config[k]=v; else if(typeof config[k]==='boolean' && typeof v==='boolean') config[k]=v; }
  config.integrator=s.cfg?.integrator==='euler'?'euler':'verlet';
  if(config.distScale<10||config.distScale>60||config.maxBodies<1||config.maxBodies>500||config.maxSubsteps<1||config.maxSubsteps>12||config.hillFactor<=0||config.soft<=0||config.zoomMin<=0||config.zoomMax<config.zoomMin||config.flareInterval<=0||config.moonDampMass<=0) throw Error('Ajustes inválidos.');
  const group=s.bodies.map((b,i)=>{
    if(!b||!['x','y','vx','vy','mass','radius','seed','rot','rotV'].every(k=>valid(b[k]))||b.mass<=0||b.radius<=0||typeof b.name!=='string'||!Number.isInteger(b.moonOf)||b.moonOf< -1||b.moonOf>=s.bodies.length||b.moonOf===i) throw Error('Cuerpo inválido.');
    const p={...b,moonOf:null,pal:PALETTES[0],stat:newStat()};
    if(b.pal && Object.keys(PALETTES[0]).every(k=>typeof b.pal[k]==='string'&&/^#[0-9a-f]{6}$/i.test(b.pal[k]))) p.pal={...b.pal};
    for(const k of Object.keys(p.stat)) if(valid(b.stat?.[k])) p.stat[k]=b.stat[k];
    return p;
  });
  group.forEach((b,i)=>{b.moonOf=group[s.bodies[i].moonOf]||null;});
  for(const b of group){const seen=new Set(); for(let p=b;p;p=p.moonOf){if(seen.has(p)) throw Error('Jerarquía orbital circular.'); seen.add(p);}}
  closeWindow(); selected=followTarget=null; Object.assign(CFG,config); recomputeDerived();
  Object.assign(star,{x:s.star.x,y:s.star.y,mass:s.star.mass,radius:s.star.radius,isStar:true}); bodies=group;
  Object.assign(cam,{x:valid(s.cam?.x)?s.cam.x:0,y:valid(s.cam?.y)?s.cam.y:0,zoom:Math.max(CFG.zoomMin,Math.min(CFG.zoomMax,valid(s.cam?.zoom)?s.cam.zoom:.095))});
  for(const [key,id] of Object.entries({trails:'lyTrails',arrows:'lyArrows',predict:'lyPredict',flare:'lyFlare',boundary:'lyBoundary'})){layers[key]=s.layers?.[key]!==false;document.getElementById(id).classList.toggle('active',layers[key]);}
  asteroidSeq=Number.isSafeInteger(s.asteroidSeq)&&s.asteroidSeq>=0?s.asteroidSeq:0;
  usedNames.clear();usedMoon.clear();for(const [set,arr] of [[usedNames,s.usedNames],[usedMoon,s.usedMoon]]) if(Array.isArray(arr)) for(const n of arr) if(typeof n==='string') set.add(n);
  systemLog.length=0;if(Array.isArray(s.systemLog)) for(const e of s.systemLog.slice(-400)) if(e&&['t','type','title','detail'].every(k=>typeof e[k]==='string')) systemLog.push(e);
  flares=Array.isArray(s.flares)?s.flares.slice(0,8).filter(f=>f&&['x','y','r','speed','maxR','rot','alpha'].every(k=>valid(f[k]))):[];
  pulseTimer=valid(s.pulseTimer)?s.pulseTimer:2.5;newRadius=valid(s.newRadius)?Math.max(MIN_R,Math.min(MAX_R,s.newRadius)):6;
  paused=s.paused===true;document.getElementById('btnPause').textContent=paused?'▶ Reanudar':'⏸ Pausa';setSpeed([1,2,4].includes(s.timeScale)?s.timeScale:2);setMode(['create','orbital','select'].includes(s.mode)?s.mode:'create');enterGame();
}
async function saveGame(){
  if(busySave)return;busySave=true;
  try{
    const filename='orbitas-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
    const blob=new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'});
    if(typeof window.showDirectoryPicker==='function'){
      try{if(!savesFolder){menuStatus('Selecciona la carpeta del juego o la carpeta saves.');const root=await window.showDirectoryPicker({mode:'readwrite'});savesFolder=root.name==='saves'?root:await root.getDirectoryHandle('saves',{create:true});}const file=await savesFolder.getFileHandle(filename,{create:true});const writer=await file.createWritable();await writer.write(blob);await writer.close();menuStatus('Partida guardada en saves/'+filename);return;}catch(e){if(e.name==='AbortError'){menuStatus('Guardado cancelado.');return;}savesFolder=null;}
    }
    const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);menuStatus('JSON descargado. Muévelo a la carpeta saves si el navegador no permite elegirla.');
  }catch(e){menuStatus('No se pudo guardar: '+e.message);}finally{busySave=false;}
}
const fileInput=document.getElementById('saveFileInput');
function loadGame(){if(busySave)return;fileInput.value='';fileInput.click();}
fileInput.addEventListener('change',async()=>{const f=fileInput.files[0];if(!f)return;try{if(f.size>10000000)throw Error('Archivo demasiado grande.');restore(JSON.parse(await f.text()));notify('Partida cargada',f.name,'✓');}catch(e){menuStatus('No se pudo cargar: '+e.message);}});
document.getElementById('normalGame').onclick=newGame;
document.getElementById('titleLoad').onclick=loadGame;
document.getElementById('loadGame').onclick=loadGame;
document.getElementById('saveGame').onclick=saveGame;
document.getElementById('resumeGame').onclick=()=>{if(!busySave)closePause();};
document.getElementById('returnTitle').onclick=()=>{if(busySave||!confirm('¿Volver al menú principal? Los cambios no guardados se perderán.'))return;closeWindow();selected=followTarget=null;dataWindow.classList.remove('open');closePause();document.body.classList.add('title-screen');menuStatus('');};
window.addEventListener('keydown',e=>{
  if(onTitle()||e.repeat||busySave)return;
  if(e.code==='Escape'){e.preventDefault();if(!pauseMenu.hidden){closePause();return;}if(currentWindowKey){closeWindow();return;}if(selected||dataWindow.classList.contains('open')){selected=followTarget=null;dataWindow.classList.remove('open');return;}openPause();}
  else if(e.code==='Space'&&pauseMenu.hidden&&!currentWindowKey&&!['BUTTON','INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)){e.preventDefault();togglePause();}
});
