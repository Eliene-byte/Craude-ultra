/* Claude Rodízio — UI */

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
const core = document.querySelector('.core');
const drawer = el('drawer');
const keysInput = el('keysInput');

let state = null;
let lastTotal = 0;
let ticksFor = 0;

/* ---------------- ticks do dial ---------------- */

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

/* ---------------- utilidades ---------------- */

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

/* ---------------- render ---------------- */

function render(next) {
  const prev = state;
  state = next;

  const on = Boolean(next.enabled);
  card.dataset.on = String(on);
  toggle.setAttribute('aria-checked', String(on));

  stateWord.textContent = on ? 'Ativa' : 'Pausada';

  const activeIndex = Math.max(0, next.keys.findIndex((k) => k.id === next.activeId));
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

  // dial
  if (ticksFor !== next.keys.length) {
    ticksFor = next.keys.length;
    buildTicks(Math.max(1, ticksFor));
  }
  const step = 360 / Math.max(1, next.keys.length);
  hand.style.transform = `rotate(${(activeIndex * step).toFixed(1)}deg)`;
  [...ticksGroup.children].forEach((tick, i) => {
    tick.classList.toggle('hot', i === activeIndex && on);
  });

  // lista de chaves
  keysList.replaceChildren(
    ...next.keys.map((key, i) => {
      const li = document.createElement('li');
      const status = key.dead ? 'dead' : key.cooling ? 'cool' : next.enabled && key.id === next.activeId ? 'on' : '';
      li.className = `key${key.id === next.activeId ? ' active' : ''}`;
      li.style.animationDelay = `${i * 30}ms`;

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

  // pulso quando uma requisição passa
  if (prev && next.totalRequests > lastTotal) {
    core.classList.remove('pulse');
    void core.offsetWidth;
    core.classList.add('pulse');
  }
  lastTotal = next.totalRequests;
}

/* ---------------- dados ---------------- */

async function refresh() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (res.ok) render(await res.json());
  } catch {
    /* offline: mantém a última tela */
  }
}

function connect() {
  try {
    const stream = new EventSource('/api/events');
    stream.onmessage = (event) => {
      try {
        render(JSON.parse(event.data));
      } catch {
        /* ignora payload quebrado */
      }
    };
    stream.onerror = () => {
      // O EventSource reconecta sozinho; o polling cobre a lacuna.
      refresh();
    };
  } catch {
    setInterval(refresh, 2000);
  }
}

/* ---------------- interações ---------------- */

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
    if (res.ok) render(await res.json());
    else throw new Error('falhou');
  } catch {
    await refresh();
  }
}

toggle.addEventListener('click', () => {
  const current = toggle.getAttribute('aria-checked') === 'true';
  setRotation(!current);
});

toggle.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    toggle.click();
  }
});

el('settings').addEventListener('click', () => {
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
  if (state && !state.demo) keysInput.focus();
  else keysInput.focus();
});

const closeDrawer = () => {
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
};

el('closeDrawer').addEventListener('click', closeDrawer);

el('saveBtn').addEventListener('click', async () => {
  const value = keysInput.value.trim();
  if (!value) {
    closeDrawer();
    return;
  }
  const save = el('saveBtn');
  save.textContent = 'Salvando…';
  save.disabled = true;
  try {
    const res = await fetch('/api/keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ keys: value }),
    });
    const data = await res.json();
    if (res.ok) {
      render(data);
      keysInput.value = '';
      closeDrawer();
    } else {
      save.textContent = data.error || 'Erro';
      setTimeout(() => {
        save.textContent = 'Salvar';
      }, 1600);
    }
  } catch {
    save.textContent = 'Erro';
  } finally {
    save.disabled = false;
    if (save.textContent === 'Salvando…') save.textContent = 'Salvar';
  }
});

el('resetBtn').addEventListener('click', async () => {
  try {
    const res = await fetch('/api/reset', { method: 'POST' });
    if (res.ok) render(await res.json());
  } catch {
    /* silencioso */
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && drawer.classList.contains('open')) closeDrawer();
});

/* ---------------- início ---------------- */

refresh();
connect();
setInterval(refresh, 5000);
