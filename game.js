'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const startScreen = document.getElementById('start-screen');
const finishScreen = document.getElementById('finish-screen');
const finishTitle = document.getElementById('finish-title');
const finishStats = document.getElementById('finish-stats');
const hud = document.getElementById('hud');
const controlsEl = document.getElementById('controls');
const speedEl = document.getElementById('speed');
const lapEl = document.getElementById('lap');
const positionEl = document.getElementById('position');
const countdownEl = document.getElementById('countdown');

const input = { left: false, right: false, throttle: false, brake: false };
const TAU = Math.PI * 2;
const TOTAL_LAPS = 3;
const TRACK_WIDTH = 250;
const ROAD_EDGE = TRACK_WIDTH / 2;
const CAR_COLORS = ['#ff3434', '#4f8cff', '#ffd447', '#32d783', '#c46cff', '#ff8b36'];

let DPR = Math.min(window.devicePixelRatio || 1, 2);
let W = 0;
let H = 0;
let state = 'menu';
let lastTime = performance.now();
let raceTime = 0;
let countdown = 0;
let countdownTick = -1;
let camera = { x: 0, y: 0, zoom: 1 };
let cars = [];
let player = null;
let particles = [];
let track = [];
let trackLength = 0;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.floor(W * DPR);
  canvas.height = Math.floor(H * DPR);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  camera.zoom = Math.max(0.72, Math.min(1.15, Math.min(W / 520, H / 780)));
}
window.addEventListener('resize', resize);
resize();

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2*p0.x - 5*p1.x + 4*p2.x - p3.x) * t2 + (-p0.x + 3*p1.x - 3*p2.x + p3.x) * t3),
    y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2*p0.y - 5*p1.y + 4*p2.y - p3.y) * t2 + (-p0.y + 3*p1.y - 3*p2.y + p3.y) * t3)
  };
}

function buildTrack() {
  const control = [
    {x: 0, y: -860}, {x: 560, y: -730}, {x: 810, y: -250}, {x: 700, y: 270},
    {x: 360, y: 730}, {x: -80, y: 860}, {x: -610, y: 680}, {x: -820, y: 220},
    {x: -690, y: -250}, {x: -400, y: -610}
  ];
  const points = [];
  const samplesPerSegment = 28;
  for (let i = 0; i < control.length; i++) {
    const p0 = control[(i - 1 + control.length) % control.length];
    const p1 = control[i];
    const p2 = control[(i + 1) % control.length];
    const p3 = control[(i + 2) % control.length];
    for (let j = 0; j < samplesPerSegment; j++) points.push(catmullRom(p0,p1,p2,p3,j/samplesPerSegment));
  }
  trackLength = 0;
  for (let i = 0; i < points.length; i++) {
    const next = points[(i+1)%points.length];
    points[i].dist = trackLength;
    points[i].angle = Math.atan2(next.y - points[i].y, next.x - points[i].x);
    trackLength += Math.hypot(next.x-points[i].x, next.y-points[i].y);
  }
  track = points;
}
buildTrack();

function trackPoint(progress, laneOffset = 0) {
  const n = track.length;
  const wrapped = ((progress % 1) + 1) % 1;
  const indexF = wrapped * n;
  const i = Math.floor(indexF) % n;
  const j = (i + 1) % n;
  const t = indexF - Math.floor(indexF);
  const x = track[i].x + (track[j].x - track[i].x) * t;
  const y = track[i].y + (track[j].y - track[i].y) * t;
  const angle = Math.atan2(track[j].y-track[i].y, track[j].x-track[i].x);
  return { x: x - Math.sin(angle)*laneOffset, y: y + Math.cos(angle)*laneOffset, angle };
}

function nearestTrackInfo(x, y) {
  let best = Infinity;
  let bestIndex = 0;
  for (let i = 0; i < track.length; i++) {
    const dx = x-track[i].x, dy = y-track[i].y;
    const d2 = dx*dx + dy*dy;
    if (d2 < best) { best = d2; bestIndex = i; }
  }
  const p = track[bestIndex];
  const dx = x-p.x, dy = y-p.y;
  const signed = dx * (-Math.sin(p.angle)) + dy * Math.cos(p.angle);
  return { distance: Math.sqrt(best), signed, progress: bestIndex / track.length, angle: p.angle, point: p };
}

function makeCar(index, isPlayer = false) {
  const row = Math.floor(index / 2);
  const lane = index % 2 === 0 ? -42 : 42;
  const startProgress = 0.030 - row * 0.008;
  const p = trackPoint(startProgress, lane);
  return {
    x: p.x, y: p.y, angle: p.angle,
    vx: 0, vy: 0, speed: 0,
    width: 34, length: 72,
    color: CAR_COLORS[index % CAR_COLORS.length],
    isPlayer, aiProgress: startProgress, lane,
    progress: startProgress, prevProgress: startProgress,
    lap: 0, finished: false, finishTime: 0,
    rankProgress: startProgress,
    steer: 0,
    maxSpeed: isPlayer ? 720 : 600 + Math.random()*70,
    number: index + 1
  };
}

function resetRace() {
  cars = [];
  for (let i = 0; i < 6; i++) cars.push(makeCar(i, i === 0));
  player = cars[0];
  raceTime = 0;
  countdown = 3.7;
  countdownTick = 4;
  state = 'countdown';
  particles = [];
  camera.x = player.x;
  camera.y = player.y;
  finishScreen.classList.remove('visible');
  startScreen.classList.remove('visible');
  hud.classList.remove('hidden');
  controlsEl.classList.remove('hidden');
}

function setControl(name, value, button) {
  input[name] = value;
  if (button) button.classList.toggle('active', value);
}

document.querySelectorAll('[data-control]').forEach(button => {
  const name = button.dataset.control;
  const down = e => { e.preventDefault(); setControl(name, true, button); };
  const up = e => { e.preventDefault(); setControl(name, false, button); };
  button.addEventListener('pointerdown', down);
  button.addEventListener('pointerup', up);
  button.addEventListener('pointercancel', up);
  button.addEventListener('pointerleave', up);
});

window.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft' || e.key === 'a') input.left = true;
  if (e.key === 'ArrowRight' || e.key === 'd') input.right = true;
  if (e.key === 'ArrowUp' || e.key === 'w') input.throttle = true;
  if (e.key === 'ArrowDown' || e.key === 's') input.brake = true;
});
window.addEventListener('keyup', e => {
  if (e.key === 'ArrowLeft' || e.key === 'a') input.left = false;
  if (e.key === 'ArrowRight' || e.key === 'd') input.right = false;
  if (e.key === 'ArrowUp' || e.key === 'w') input.throttle = false;
  if (e.key === 'ArrowDown' || e.key === 's') input.brake = false;
});

document.getElementById('start-button').addEventListener('click', resetRace);
document.getElementById('restart-button').addEventListener('click', resetRace);

function vibrate(pattern) {
  if (navigator.vibrate) navigator.vibrate(pattern);
}

function updatePlayer(car, dt) {
  const info = nearestTrackInfo(car.x, car.y);
  const onRoad = info.distance < ROAD_EDGE;
  const throttle = input.throttle ? 1 : 0;
  const brake = input.brake ? 1 : 0;
  const steerInput = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  car.steer += (steerInput - car.steer) * Math.min(1, dt * 10);

  const forwardX = Math.cos(car.angle), forwardY = Math.sin(car.angle);
  const currentForward = car.vx*forwardX + car.vy*forwardY;
  const max = onRoad ? car.maxSpeed : 280;
  let engine = throttle * (onRoad ? 820 : 380);
  if (currentForward > max) engine *= 0.12;
  car.vx += forwardX * engine * dt;
  car.vy += forwardY * engine * dt;

  if (brake) {
    const brakeFactor = Math.max(0, 1 - 3.7*dt);
    car.vx *= brakeFactor;
    car.vy *= brakeFactor;
  }

  const velocity = Math.hypot(car.vx, car.vy);
  const turnGrip = Math.min(1, velocity / 180);
  car.angle += car.steer * turnGrip * (onRoad ? 2.15 : 1.2) * dt * (currentForward >= 0 ? 1 : -1);

  const newFX = Math.cos(car.angle), newFY = Math.sin(car.angle);
  const longitudinal = car.vx*newFX + car.vy*newFY;
  const lateral = car.vx*(-newFY) + car.vy*newFX;
  const grip = onRoad ? 7.5 : 2.2;
  const latAfter = lateral * Math.max(0, 1-grip*dt);
  car.vx = newFX*longitudinal + (-newFY)*latAfter;
  car.vy = newFY*longitudinal + newFX*latAfter;

  const drag = onRoad ? 0.42 : 1.5;
  const dragFactor = Math.max(0, 1-drag*dt);
  car.vx *= dragFactor;
  car.vy *= dragFactor;

  car.x += car.vx*dt;
  car.y += car.vy*dt;
  car.speed = Math.hypot(car.vx, car.vy);

  if (!onRoad && car.speed > 170 && Math.random() < dt*18) {
    particles.push({x: car.x, y: car.y, life: .55, size: 4+Math.random()*7, vx: -car.vx*.18+(Math.random()-.5)*40, vy: -car.vy*.18+(Math.random()-.5)*40});
  }
}

function updateAI(car, dt) {
  if (car.finished) return;
  const targetLook = 0.012 + Math.min(.018, car.speed / 30000);
  const target = trackPoint(car.aiProgress + targetLook, car.lane);
  const dx = target.x-car.x, dy = target.y-car.y;
  const desired = Math.atan2(dy,dx);
  let delta = ((desired-car.angle+Math.PI) % TAU + TAU) % TAU - Math.PI;
  car.angle += Math.max(-2.5*dt, Math.min(2.5*dt, delta));

  const curvatureTarget = trackPoint(car.aiProgress + .027, car.lane);
  const curveAngle = Math.abs((((curvatureTarget.angle-target.angle+Math.PI)%TAU)+TAU)%TAU-Math.PI);
  const desiredSpeed = car.maxSpeed * Math.max(.58, 1-curveAngle*1.5);
  car.speed += (desiredSpeed-car.speed)*Math.min(1,dt*1.45);
  car.x += Math.cos(car.angle)*car.speed*dt;
  car.y += Math.sin(car.angle)*car.speed*dt;

  const nearest = nearestTrackInfo(car.x,car.y);
  car.aiProgress = nearest.progress;
  car.progress = nearest.progress;
}

function updateLap(car) {
  const info = nearestTrackInfo(car.x, car.y);
  car.prevProgress = car.progress;
  car.progress = info.progress;
  if (car.prevProgress > .88 && car.progress < .12 && car.speed > 80) {
    car.lap++;
    if (car.lap >= TOTAL_LAPS && !car.finished) {
      car.finished = true;
      car.finishTime = raceTime;
      if (car.isPlayer) finishRace();
    }
  }
  car.rankProgress = car.lap + car.progress;
}

function resolveCollisions() {
  for (let i=0;i<cars.length;i++) for (let j=i+1;j<cars.length;j++) {
    const a=cars[i], b=cars[j];
    const dx=b.x-a.x, dy=b.y-a.y;
    const d=Math.hypot(dx,dy);
    const min=34;
    if (d>0 && d<min) {
      const nx=dx/d, ny=dy/d;
      const push=(min-d)*.55;
      a.x-=nx*push; a.y-=ny*push;
      b.x+=nx*push; b.y+=ny*push;
      if (a.isPlayer || b.isPlayer) vibrate(18);
      if (a.isPlayer) { a.vx-=nx*70; a.vy-=ny*70; }
      if (b.isPlayer) { b.vx+=nx*70; b.vy+=ny*70; }
    }
  }
}

function finishRace() {
  state = 'finished';
  const sorted = [...cars].sort((a,b)=>b.rankProgress-a.rankProgress);
  const pos = sorted.indexOf(player)+1;
  finishTitle.textContent = pos === 1 ? 'ПОБЕДА!' : `${pos}-Е МЕСТО`;
  finishStats.textContent = `Время: ${formatTime(raceTime)} · Максимум: ${Math.round(player.maxObservedSpeed || 0)} км/ч`;
  setTimeout(()=>finishScreen.classList.add('visible'), 450);
  vibrate(pos === 1 ? [80,50,120] : 80);
}

function formatTime(sec) {
  const m=Math.floor(sec/60); const s=Math.floor(sec%60); const ms=Math.floor((sec%1)*10);
  return `${m}:${String(s).padStart(2,'0')}.${ms}`;
}

function update(dt) {
  if (state === 'countdown') {
    countdown -= dt;
    const shown = Math.ceil(countdown);
    if (shown !== countdownTick) {
      countdownTick = shown;
      countdownEl.textContent = shown > 0 ? shown : 'GO!';
      if (shown <= 0) vibrate(45);
    }
    if (countdown <= -.45) { countdownEl.textContent=''; state='racing'; }
  }

  if (state === 'racing' || state === 'countdown') {
    if (state === 'racing') raceTime += dt;
    const activeDt = state === 'racing' ? dt : 0;
    updatePlayer(player, activeDt);
    for (let i=1;i<cars.length;i++) updateAI(cars[i], activeDt);
    resolveCollisions();
    cars.forEach(updateLap);
    player.maxObservedSpeed = Math.max(player.maxObservedSpeed || 0, player.speed*.52);

    camera.x += (player.x-camera.x)*Math.min(1,dt*5.5);
    camera.y += (player.y-camera.y)*Math.min(1,dt*5.5);

    const sorted=[...cars].sort((a,b)=>b.rankProgress-a.rankProgress);
    positionEl.textContent=`${sorted.indexOf(player)+1} / ${cars.length}`;
    lapEl.textContent=`${Math.min(TOTAL_LAPS,player.lap+1)} / ${TOTAL_LAPS}`;
    speedEl.textContent=Math.round(player.speed*.52);
  }

  particles.forEach(p=>{p.x+=p.vx*dt;p.y+=p.vy*dt;p.life-=dt;p.size+=dt*8;});
  particles=particles.filter(p=>p.life>0);
}

function worldToScreen(x,y) {
  return { x:(x-camera.x)*camera.zoom+W/2, y:(y-camera.y)*camera.zoom+H/2 };
}

function drawTrackPath(width, stroke) {
  ctx.beginPath();
  track.forEach((p,i)=>{ const s=worldToScreen(p.x,p.y); if(i===0)ctx.moveTo(s.x,s.y);else ctx.lineTo(s.x,s.y); });
  ctx.closePath();
  ctx.lineWidth=width*camera.zoom;
  ctx.lineJoin='round'; ctx.lineCap='round'; ctx.strokeStyle=stroke; ctx.stroke();
}

function drawBackground() {
  ctx.fillStyle='#183f28'; ctx.fillRect(0,0,W,H);
  const grid=70*camera.zoom;
  const ox=(((-camera.x)*camera.zoom+W/2)%grid+grid)%grid;
  const oy=(((-camera.y)*camera.zoom+H/2)%grid+grid)%grid;
  ctx.strokeStyle='rgba(255,255,255,.018)'; ctx.lineWidth=1;
  for(let x=ox;x<W;x+=grid){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
  for(let y=oy;y<H;y+=grid){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
}

function drawTrack() {
  drawTrackPath(TRACK_WIDTH+56,'#d9d9d7');
  drawTrackPath(TRACK_WIDTH+36,'#c73737');
  drawTrackPath(TRACK_WIDTH+18,'#f4f4f0');
  drawTrackPath(TRACK_WIDTH,'#34363a');
  drawTrackPath(4,'rgba(255,255,255,.16)');

  ctx.setLineDash([24*camera.zoom,24*camera.zoom]);
  drawTrackPath(3,'rgba(255,255,255,.24)');
  ctx.setLineDash([]);

  const start=trackPoint(0);
  const s=worldToScreen(start.x,start.y);
  ctx.save(); ctx.translate(s.x,s.y); ctx.rotate(start.angle);
  const tile=12*camera.zoom;
  for(let r=-5;r<=5;r++) for(let c=-1;c<=1;c++) {
    ctx.fillStyle=(r+c)%2===0?'#f5f5f5':'#181818';
    ctx.fillRect(-tile*1.5+c*tile, r*tile, tile,tile);
  }
  ctx.restore();
}

function drawCar(car) {
  const s=worldToScreen(car.x,car.y);
  ctx.save(); ctx.translate(s.x,s.y); ctx.rotate(car.angle); ctx.scale(camera.zoom,camera.zoom);
  ctx.shadowColor='rgba(0,0,0,.45)';ctx.shadowBlur=10;ctx.shadowOffsetY=7;
  ctx.fillStyle='#111';
  ctx.fillRect(-27,-25,12,20);ctx.fillRect(15,-25,12,20);ctx.fillRect(-27,7,12,20);ctx.fillRect(15,7,12,20);
  ctx.shadowColor='transparent';
  ctx.fillStyle=car.color;
  ctx.fillRect(-17,-31,34,62);
  ctx.fillRect(-29,-32,58,9);
  ctx.fillRect(-26,23,52,10);
  ctx.beginPath();ctx.moveTo(-17,-31);ctx.lineTo(0,-43);ctx.lineTo(17,-31);ctx.closePath();ctx.fill();
  ctx.fillStyle='#0c1118';ctx.fillRect(-10,-9,20,25);
  ctx.fillStyle='rgba(255,255,255,.9)';ctx.font='900 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(car.number),0,18);
  if(car.isPlayer){ctx.strokeStyle='rgba(255,255,255,.92)';ctx.lineWidth=2;ctx.strokeRect(-18,-32,36,64);}
  ctx.restore();
}

function drawParticles() {
  particles.forEach(p=>{const s=worldToScreen(p.x,p.y);ctx.globalAlpha=Math.max(0,p.life/.55)*.4;ctx.fillStyle='#d9c6a5';ctx.beginPath();ctx.arc(s.x,s.y,p.size*camera.zoom,0,TAU);ctx.fill();});
  ctx.globalAlpha=1;
}

function drawMiniMap() {
  if (state==='menu') return;
  const size=92, cx=W-size/2-16, cy=H*0.48;
  ctx.save();ctx.translate(cx,cy);ctx.scale(.045,.045);
  ctx.beginPath();track.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.lineWidth=80;ctx.strokeStyle='rgba(0,0,0,.42)';ctx.stroke();
  cars.forEach(c=>{ctx.fillStyle=c.isPlayer?'#fff':c.color;ctx.beginPath();ctx.arc(c.x,c.y,c.isPlayer?45:32,0,TAU);ctx.fill();});ctx.restore();
}

function render() {
  ctx.clearRect(0,0,W,H);
  drawBackground();
  drawTrack();
  drawParticles();
  [...cars].sort((a,b)=>a.y-b.y).forEach(drawCar);
  drawMiniMap();
}

function loop(now) {
  const dt=Math.min(.035,(now-lastTime)/1000||0);
  lastTime=now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

if ('serviceWorker' in navigator) {
  window.addEventListener('load',()=>navigator.serviceWorker.register('./service-worker.js').catch(()=>{}));
}
