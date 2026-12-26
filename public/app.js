/* Craude Ultra · Rodízio — UI */

const el = (id) => document.getElementById(id);

const card = el('card');
const toggle = el('toggle');
const stateWord = el('stateWord');
const stateSub = el('stateSub');
const modeLabel = el('mode');
const keysList = el('keys');
const keyCount = el('keyCount');
const totalEl = el('total');
const failsEl = el('fails');
const uptimeEl = el('uptime');
const hand = el('hand');
const ticksGroup = el('ticks');
const dial = el('dial');
const core = document.querySelector('.core');

let state = null;
let lastTotal = 0;
let lastActive = null;
let ticksFor = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ================================================================
 * Boot: baixa o cliente Cloudflare antes de mostrar a janela
 * ================================================================ */

const boot = el('boot');
const bootStatus = el('bootStatus');
const bootFill = el('bootFill');
const bootPct = el('bootPct');
const bootBytes = el('bootBytes');
const bootRing = el('bootRing');
const bootSkip = el('bootSkip');

const RING_LEN = 282.74;
let bootDone = false;
let bootAbort = null;

function setProgress(value) {
  const v = Math.max(0, Math.min(1, value));
  bootFill.style.width = `${(v * 100).toFixed(1)}%`;
  bootPct.textContent = `${Math.round(v * 100)}%`;
  bootRing.style.strokeDashoffset = String(RING_LEN * (1 - v));
}

function humanBytes(bytes) {
  if (!bytes) return '—';
  const mb = bytes / 1048576;
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

function finishBoot() {
  if (bootDone) return;
  bootDone = true;
  setProgress(1);
  bootStatus.textContent = 'Tudo pronto';
  boot.classList.add('is-done');
  document.body.dataset.state = 'ready';
  try {
    sessionStorage.setItem('craude:booted', '1');
  } catch {
    /* modo privado */
  }
  setTimeout(() => {
    boot.hidden = true;
  }, 820);
}

async function simulatedBoot(reason) {
  bootStatus.textContent = reason;
  bootBytes.textContent = 'Cloudflare WARP · MSI';
  for (let i = 0; i <= 100; i += 3) {
    setProgress(i / 100);
    await sleep(14);
  }
  await sleep(240);
  finishBoot();
}

async function runBoot() {
  let info = null;
  try {
    info = await fetch('/api/boot', { cache: 'no-store' }).then((r) => r.json());
  } catch {
    /* servidor sem /api/boot */
  }

  const installer = info && info.installer;
  const seen = (() => {
    try {
      return sessionStorage.getItem('craude:booted') === '1';
    } catch {
      return false;
    }
  })();

  if (!installer) {
    await simulatedBoot('Cloudflare WARP não encontrado · seguindo');
    return;
  }

  if (seen) {
    bootStatus.textContent = 'Cliente Cloudflare já baixado nesta sessão';
    await simulatedBoot('Verificando o cliente Cloudflare…');
    return;
  }

  bootAbort = new AbortController();
  const startedAt = Date.now();

  try {
    bootStatus.textContent = `Baixando ${installer.name}`;
    const res = await fetch(installer.url, { cache: 'no-store', signal: bootAbort.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

    const total = Number(res.headers.get('content-length')) || installer.size || 0;
    const reader = res.body.getReader();
    let got = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      setProgress(total ? got / total : got / (installer.size || got));
      bootBytes.textContent = `${humanBytes(got)} / ${humanBytes(total)}`;
      if (Date.now() - startedAt > 20000) {
        reader.cancel().catch(() => {});
        break;
      }
    }

    setProgress(1);
    bootStatus.textContent = 'Verificando integridade';
    bootBytes.textContent = `${humanBytes(got)} · cliente pronto`;
    await sleep(520);
    bootStatus.textContent = 'Abrindo o Craude Ultra';
    await sleep(360);
    finishBoot();
  } catch (err) {
    if (err.name === 'AbortError') {
      finishBoot();
      return;
    }
    await simulatedBoot('Não foi possível baixar · seguindo sem o cliente');
  }
}

bootSkip.addEventListener('click', () => {
  if (bootAbort) bootAbort.abort();
  finishBoot();
});

/* ================================================================
 * Chuva de ícones no fundo (canvas, bem leve)
 * ================================================================ */

const rainCanvas = el('rain');
const rainCtx = rainCanvas.getContext ? rainCanvas.getContext('2d') : null;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let rainShape = null;
let drops = [];
let rainW = 0;
let rainH = 0;
let rainDpr = 1;
let rainRaf = 0;
let rainLast = 0;

function buildShape() {
  const path = document.querySelector('#claude-mark path');
  const d = path && path.getAttribute('d');
  if (d && window.Path2D) rainShape = new Path2D(d);
}

function spawnDrop(spread) {
  return {
    x: Math.random() * rainW,
    y: spread ? Math.random() * rainH : -40 - Math.random() * 160,
    size: 13 + Math.random() * 21,
    rot: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 0.34,
    vy: 7 + Math.random() * 13,
    vx: (Math.random() - 0.5) * 7,
    alpha: 0.05 + Math.random() * 0.075,
  };
}

function resizeRain() {
  if (!rainCtx) return;
  rainDpr = Math.min(2, window.devicePixelRatio || 1);
  rainW = window.innerWidth;
  rainH = window.innerHeight;
  rainCanvas.width = Math.round(rainW * rainDpr);
  rainCanvas.height = Math.round(rainH * rainDpr);
  rainCtx.setTransform(rainDpr, 0, 0, rainDpr, 0, 0);

  const count = Math.max(6, Math.min(16, Math.round(rainW / 110)));
  drops = Array.from({ length: count }, () => spawnDrop(true));
}

function paintRain(dt) {
  if (!rainCtx) return;
  rainCtx.clearRect(0, 0, rainW, rainH);
  if (!rainShape) return;

  const on = !state || state.enabled;
  const base = on ? [217, 119, 87] : [214, 211, 200];

  for (const d of drops) {
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.rot += d.spin * dt;
    if (d.y - d.size > rainH + 30) Object.assign(d, spawnDrop(false));
    if (d.x < -60) d.x = rainW + 50;
    if (d.x > rainW + 60) d.x = -50;

    const scale = d.size / 48;
    rainCtx.save();
    rainCtx.translate(d.x, d.y);
    rainCtx.rotate(d.rot);
    rainCtx.scale(scale, scale);
    rainCtx.translate(-24, -24);
    rainCtx.fillStyle = `rgba(${base[0]}, ${base[1]}, ${base[2]}, ${on ? d.alpha : d.alpha * 0.75})`;
    rainCtx.fill(rainShape);
    rainCtx.restore();
  }
}

function rainLoop(now) {
  const dt = Math.min(0.05, (now - rainLast) / 1000 || 0);
  rainLast = now;
  paintRain(dt);
  rainRaf = requestAnimationFrame(rainLoop);
}

function startRain() {
  if (!rainCtx) return;
  buildShape();
  resizeRain();
  if (reduceMotion) {
    paintRain(0);
    return;
  }
  rainLast = performance.now();
  cancelAnimationFrame(rainRaf);
  rainRaf = requestAnimationFrame(rainLoop);
}

window.addEventListener('resize', () => {
  resizeRain();
  if (reduceMotion) paintRain(0);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAnimationFrame(rainRaf);
  } else if (!reduceMotion) {
    rainLast = performance.now();
    rainRaf = requestAnimationFrame(rainLoop);
  }
});

/* ================================================================
 * Dial
 * ================================================================ */

function buildTicks(n) {
  const radius = 37.4;
  const length = 4.2;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < n; i += 1) {
    const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
    const x1 = 50 + Math.cos(angle) * radius;
    const y1 = 50 + Math.sin(angle) * radius;
    const x2 = 50 + Math.cos(angle) * (radius + length);
    const y2 = 50 + Math.sin(angle) * (radius + length);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', x1.toFixed(2));
    line.setAttribute('y1', y1.toFixed(2));
    line.setAttribute('x2', x2.toFixed(2));
    line.setAttribute('y2', y2.toFixed(2));
    line.setAttribute('class', 'tick');
    frag.appendChild(line);
  }
  ticksGroup.replaceChildren(frag);
}

function timeAgo(ms) {
  if (ms < 1000) return '0s';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/* ================================================================
 * Render
 * ================================================================ */

function render(next) {
  const prev = state;
  state = next;

  const on = Boolean(next.enabled);
  card.dataset.on = String(on);
  toggle.setAttribute('aria-checked', String(on));

  stateWord.textContent = on ? 'Ativa' : 'Pausada';

  const activeIndex = Math.max(
    0,
    next.keys.findIndex((k) => k.id === next.activeId),
  );
  const nextIndex = next.cursor % Math.max(1, next.keys.length);
  const nextKey = next.keys[nextIndex];

  stateSub.textContent = on
    ? nextKey
      ? `próxima · ${nextKey.label}`
      : 'nenhuma chave'
    : 'tudo na chave principal';

  modeLabel.textContent = next.demo
    ? `demonstração · ${plural(next.keys.length, 'chave fictícia', 'chaves fictícias')}`
    : `ao vivo · ${plural(next.keys.length, 'chave', 'chaves')}`;

  keyCount.textContent = `${next.keys.length}`;
  totalEl.textContent = next.totalRequests;
  failsEl.textContent = next.totalFailures;
  uptimeEl.textContent = timeAgo(next.uptime);

  if (ticksFor !== next.keys.length) {
    ticksFor = next.keys.length;
    buildTicks(Math.max(1, ticksFor));
  }
  const step = 360 / Math.max(1, next.keys.length);
  hand.style.transform = `rotate(${(activeIndex * step).toFixed(1)}deg)`;
  [...ticksGroup.children].forEach((tick, i) => {
    tick.classList.toggle('hot', i === activeIndex && on);
  });

  keysList.replaceChildren(
    ...next.keys.map((key, i) => {
      const li = document.createElement('li');
      const status = key.dead ? 'dead' : key.cooling ? 'cool' : on && key.id === next.activeId ? 'on' : '';
      li.className = `key${key.id === next.activeId ? ' active' : ''}`;
      li.style.animationDelay = `${i * 34}ms`;

      const led = document.createElement('span');
      led.className = `led ${status}`.trim();

      const name = document.createElement('div');
      name.className = 'key-name';
      const label = document.createElement('b');
      label.textContent = key.label;
      const masked = document.createElement('span');
      masked.textContent = key.masked;
      name.append(label, masked);

      const uses = document.createElement('span');
      uses.className = 'key-uses';
      uses.textContent = key.dead
        ? 'recusada'
        : key.cooling
          ? `espera ${Math.ceil(key.cooldownLeft / 1000)}s`
          : `${key.uses}×`;

      li.append(led, name, uses);
      return li;
    }),
  );

  // pulso a cada requisição e "hit" quando a chave muda
  if (prev && next.totalRequests > lastTotal) {
    core.classList.remove('pulse');
    void core.offsetWidth;
    core.classList.add('pulse');
  }
  if (prev && next.activeId !== lastActive && prev.activeId) {
    dial.classList.add('hit');
    setTimeout(() => dial.classList.remove('hit'), 420);
  }
  lastTotal = next.totalRequests;
  lastActive = next.activeId;
}

/* ================================================================
 * Dados
 * ================================================================ */

async function refresh() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (res.ok) render(await res.json());
  } catch {
    /* mantém a última tela */
  }
}

function connect() {
  try {
    const stream = new EventSource('/api/events');
    stream.onmessage = (event) => {
      try {
        render(JSON.parse(event.data));
      } catch {
        /* payload quebrado */
      }
    };
    stream.onerror = () => refresh();
  } catch {
    setInterval(refresh, 2000);
  }
}

/* ================================================================
 * Interações
 * ================================================================ */

async function setRotation(enabled) {
  toggle.setAttribute('aria-checked', String(enabled));
  card.dataset.on = String(enabled);
  stateWord.textContent = enabled ? 'Ativa' : 'Pausada';
  try {
    const res = await fetch('/api/rotation', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (!res.ok) throw new Error('falhou');
    render(await res.json());
  } catch {
    await refresh();
  }
}

toggle.addEventListener('click', () => {
  toggle.classList.remove('tap');
  void toggle.offsetWidth;
  toggle.classList.add('tap');
  setTimeout(() => toggle.classList.remove('tap'), 700);
  setRotation(toggle.getAttribute('aria-checked') !== 'true');
});

toggle.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    toggle.click();
  }
});

/* ================================================================
 * Início
 * ================================================================ */

startRain();
refresh();
connect();
setInterval(refresh, 5000);
runBoot();
