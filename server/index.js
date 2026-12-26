/**
 * Claude Rodízio — servidor de rodízio de chaves da API da Anthropic.
 *
 * - Expõe um endpoint compatível com a API de Mensagens da Anthropic
 *   (POST /v1/messages) que distribui as requisições entre várias chaves
 *   em modo round-robin, com cooldown automático em 429/5xx e failover.
 * - Serve a mini janela (UI) em /.
 * - Sem dependências externas: só o http nativo do Node.
 */

import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { existsSync, createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
// no desktop o app roda de uma pasta temporária (portable) ou de Program Files, onde não dá para escrever:
// as chaves vão para a pasta de dados do usuário.
const DATA_DIR = process.env.CRAUDE_DATA_DIR || ROOT;
const KEYS_FILE = path.join(DATA_DIR, 'keys.json');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const API_BASE = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, '');
const COOLDOWN_MS = Number(process.env.COOLDOWN_MS || 45_000);
const MAX_ATTEMPTS = Number(process.env.MAX_ATTEMPTS || 4);

// Instalador do cliente Cloudflare que a tela de boot baixa antes de abrir.
const INSTALLER_FILE = process.env.INSTALLER_FILE || 'Cloudflare_WARP_2026.8.2115.0.msi';
const INSTALLER_PATH = path.join(ROOT, INSTALLER_FILE);
const INSTALLER_URL = '/installers/cloudflare-warp.msi';

function installerInfo() {
  try {
    if (!existsSync(INSTALLER_PATH)) return null;
    const st = statSync(INSTALLER_PATH);
    if (!st.isFile() || st.size === 0) return null;
    return { name: INSTALLER_FILE, size: st.size, url: INSTALLER_URL, modified: st.mtime.toISOString() };
  } catch {
    return null;
  }
}

let installerHash = { key: '', sha256: null };

async function installerSha256(info) {
  const key = `${info.size}:${info.modified}`;
  if (installerHash.key === key) return installerHash.sha256;
  const sha256 = await new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(INSTALLER_PATH);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
  installerHash = { key, sha256 };
  return sha256;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

/* ------------------------------------------------------------------ *
 * Estado do rodízio
 * ------------------------------------------------------------------ */

const runtime = {
  enabled: true,
  demo: true,
  cursor: 0,
  activeId: null,
  startedAt: Date.now(),
  totalRequests: 0,
  totalFailures: 0,
  switched: 0,
  keys: [],
  events: [],
  clients: new Set(),
};

const mask = (secret) => {
  const s = String(secret || '');
  if (!s) return '—';
  if (s.length <= 10) return `${s.slice(0, 2)}••••`;
  return `${s.slice(0, 8)}…${s.slice(-4)}`;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeKey(entry, index) {
  const secret = String(entry.key || '');
  return {
    id: `k${index + 1}`,
    label: entry.label || `Chave ${index + 1}`,
    secret,
    masked: entry.demo ? 'fictícia' : mask(secret),
    demo: Boolean(entry.demo),
    uses: Number(entry.uses || 0),
    failures: Number(entry.failures || 0),
    cooldownUntil: 0,
    lastUsedAt: 0,
    lastLatency: null,
    lastStatus: null,
    dead: false,
  };
}

function pushEvent(text, tone = 'info') {
  runtime.events.unshift({ text, tone, at: Date.now() });
  if (runtime.events.length > 12) runtime.events.length = 12;
}

async function loadKeys() {
  let entries = [];

  if (existsSync(KEYS_FILE)) {
    try {
      const raw = JSON.parse(await readFile(KEYS_FILE, 'utf8'));
      const list = Array.isArray(raw) ? raw : raw.keys || [];
      entries = list
        .map((e) => (typeof e === 'string' ? { key: e } : e))
        .filter((e) => e && typeof e.key === 'string' && e.key.trim());
    } catch (err) {
      console.error('[rodízio] keys.json inválido:', err.message);
    }
  }

  if (!entries.length && process.env.ANTHROPIC_KEYS) {
    entries = process.env.ANTHROPIC_KEYS.split(/[\s,;]+/)
      .filter(Boolean)
      .map((key) => ({ key }));
  }

  if (!entries.length && process.env.ANTHROPIC_API_KEY) {
    entries = [{ key: process.env.ANTHROPIC_API_KEY, label: 'Chave principal' }];
  }

  runtime.demo = entries.length === 0;

  if (runtime.demo) {
    const count = Math.max(2, Math.min(8, Number(process.env.DEMO_KEYS || 4)));
    entries = Array.from({ length: count }, (_, i) => ({
      key: `demo-${String(i + 1).padStart(2, '0')}-simulada-nao-e-uma-chave-real`,
      label: `Chave ${i + 1}`,
      demo: true,
    }));
  }

  const previous = new Map(runtime.keys.map((k) => [k.secret, k]));
  runtime.keys = entries.map((entry, i) => {
    const key = makeKey(entry, i);
    const old = previous.get(key.secret);
    if (old) {
      key.uses = old.uses;
      key.failures = old.failures;
      key.lastUsedAt = old.lastUsedAt;
      key.lastLatency = old.lastLatency;
      key.lastStatus = old.lastStatus;
    }
    return key;
  });

  runtime.cursor = 0;
  runtime.activeId = runtime.keys[0]?.id ?? null;
  pushEvent(
    runtime.demo
      ? `Modo demonstração · ${runtime.keys.length} chaves fictícias`
      : `${runtime.keys.length} chave(s) carregada(s)`,
    'info',
  );
}

/* ------------------------------------------------------------------ *
 * Seleção de chave (round-robin + cooldown)
 * ------------------------------------------------------------------ */

function pickKey() {
  const now = Date.now();
  const list = runtime.keys;
  if (!list.length) return null;

  const healthy = (k) => !k.dead && k.cooldownUntil <= now;

  if (!runtime.enabled) {
    // Rodízio pausado: tudo vai para a primeira chave saudável.
    return list.find(healthy) || list[0];
  }

  for (let i = 0; i < list.length; i += 1) {
    const idx = (runtime.cursor + i) % list.length;
    const candidate = list[idx];
    if (healthy(candidate)) {
      runtime.cursor = (idx + 1) % list.length;
      return candidate;
    }
  }

  // Todas em cooldown: escolhe a que volta mais cedo.
  return [...list].sort((a, b) => a.cooldownUntil - b.cooldownUntil)[0];
}

/* ------------------------------------------------------------------ *
 * Chamada ao provedor
 * ------------------------------------------------------------------ */

const DEMO_TEXT = [
  'Rodízio funcionando. Esta resposta foi gerada em modo demonstração — adicione chaves reais para valer.',
  'Chave alternada com sucesso. O ponteiro do rodízio já aponta para a próxima.',
  'Tudo certo por aqui. Requisição distribuída sem tocar no limite de taxa.',
  'Resposta simulada: a próxima chamada vai para outra chave da fila.',
];

async function callProvider(key, body) {
  if (runtime.demo || key.demo) {
    await sleep(260 + Math.random() * 420);
    // Falha ocasional para mostrar o cooldown em ação.
    if (runtime.keys.length > 1 && Math.random() < 0.05) {
      return {
        ok: false,
        status: 429,
        text: JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'simulado' } }),
      };
    }
    const text = DEMO_TEXT[Math.floor(Math.random() * DEMO_TEXT.length)];
    const payload = {
      id: `msg_demo_${Math.random().toString(36).slice(2, 12)}`,
      type: 'message',
      role: 'assistant',
      model: body?.model || 'claude-sonnet-4-5',
      content: [{ type: 'text', text: `${text} (${key.label})` }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 14, output_tokens: 26 },
      rodizio: { key: key.label, demo: true },
    };
    return { ok: true, status: 200, text: JSON.stringify(payload, null, 2) };
  }

  const res = await fetch(`${API_BASE}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key.secret,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

async function dispatch(body) {
  const attempts = Math.min(MAX_ATTEMPTS, Math.max(1, runtime.keys.length));
  let last = { status: 502, text: JSON.stringify({ type: 'error', error: { message: 'Sem chaves disponíveis' } }) };

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const key = pickKey();
    if (!key) break;

    const startedAt = Date.now();
    let result;
    try {
      result = await callProvider(key, body);
    } catch (err) {
      result = {
        ok: false,
        status: 502,
        text: JSON.stringify({ type: 'error', error: { type: 'api_error', message: String(err.message || err) } }),
      };
    }

    const latency = Date.now() - startedAt;
    key.lastLatency = latency;
    key.lastStatus = result.status;
    key.lastUsedAt = Date.now();

    if (result.ok) {
      key.uses += 1;
      runtime.totalRequests += 1;
      if (runtime.activeId !== key.id) runtime.switched += 1;
      runtime.activeId = key.id;
      broadcast();
      return { ok: true, status: result.status, key, text: result.text };
    }

    last = result;
    key.failures += 1;
    runtime.totalFailures += 1;

    if (result.status === 401 || result.status === 403) {
      key.dead = true;
      key.cooldownUntil = Date.now() + COOLDOWN_MS * 8;
      pushEvent(`${key.label}: credencial recusada (${result.status})`, 'bad');
    } else if (result.status === 429 || result.status === 529 || result.status >= 500) {
      key.cooldownUntil = Date.now() + COOLDOWN_MS;
      pushEvent(`${key.label}: ${result.status === 429 ? 'limite de taxa' : `erro ${result.status}`} · em cooldown`, 'warn');
    } else {
      // 400/404/422: erro do próprio pedido, trocar de chave não resolve.
      broadcast();
      return { ok: false, status: result.status, key, text: result.text };
    }

    broadcast();
  }

  return { ok: false, status: last.status, key: null, text: last.text };
}

/* ------------------------------------------------------------------ *
 * Snapshot + SSE
 * ------------------------------------------------------------------ */

function snapshot() {
  const now = Date.now();
  return {
    enabled: runtime.enabled,
    demo: runtime.demo,
    activeId: runtime.activeId,
    cursor: runtime.cursor,
    totalRequests: runtime.totalRequests,
    totalFailures: runtime.totalFailures,
    switched: runtime.switched,
    uptime: now - runtime.startedAt,
    revoked: runtime.keys.filter((k) => k.dead).length,
    keys: runtime.keys.map((k) => ({
      id: k.id,
      label: k.label,
      masked: k.masked,
      uses: k.uses,
      failures: k.failures,
      demo: k.demo,
      dead: k.dead,
      cooling: k.cooldownUntil > now,
      cooldownLeft: Math.max(0, k.cooldownUntil - now),
      lastLatency: k.lastLatency,
      lastStatus: k.lastStatus,
    })),
    events: runtime.events.slice(0, 6),
  };
}

function broadcast() {
  const payload = `data: ${JSON.stringify(snapshot())}\n\n`;
  for (const res of runtime.clients) {
    try {
      res.write(payload);
    } catch {
      runtime.clients.delete(res);
    }
  }
}

/* ------------------------------------------------------------------ *
 * HTTP helpers
 * ------------------------------------------------------------------ */

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) {
        reject(new Error('Corpo da requisição grande demais'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** mtime do css + do js: vira ?v= nas tags do index para furar cache de navegador. */
async function assetStamp() {
  const stamps = await Promise.all(
    ['styles.css', 'app.js'].map(async (name) => {
      try {
        const info = await stat(path.join(PUBLIC_DIR, name));
        return Math.round(info.mtimeMs).toString(36);
      } catch {
        return '0';
      }
    }),
  );
  return stamps.join('');
}

async function serveStatic(res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.join(PUBLIC_DIR, relative);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    let data = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();

    if (relative === 'index.html') {
      const stamp = await assetStamp();
      data = Buffer.from(
        data
          .toString('utf8')
          .replace(/(styles\.css|app\.js)(\?[^"']*)?/g, `$1?v=${stamp}`),
      );
    }

    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      // html, css e js nunca ficam guardados: cada recarga traz o que está no disco
      'cache-control': ext === '.html' || ext === '.css' || ext === '.js' ? 'no-store' : 'no-cache',
      pragma: 'no-cache',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Não encontrado');
  }
}

/* ------------------------------------------------------------------ *
 * Servidor
 * ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;

  try {
    if (req.method === 'GET' && (pathname === '/api/state' || pathname === '/api/keys')) {
      return json(res, 200, snapshot());
    }

    if (req.method === 'GET' && pathname === '/api/boot') {
      const info = installerInfo();
      // sha256 real do arquivo em disco (cacheado por mtime+tamanho)
      if (info) info.sha256 = await installerSha256(info).catch(() => null);
      return json(res, 200, {
        installer: info,
        desktop: Boolean(process.env.CRAUDE_EMBED),
        demo: runtime.demo,
        keys: runtime.keys.length,
        enabled: runtime.enabled,
      });
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && pathname === INSTALLER_URL) {
      const info = installerInfo();
      if (!info) {
        return json(res, 404, { error: `Instalador ausente: ${INSTALLER_FILE}` });
      }
      res.writeHead(200, {
        'content-type': 'application/x-msi',
        'content-length': info.size,
        'content-disposition': `inline; filename="${info.name}"`,
        'accept-ranges': 'none',
        'cache-control': 'public, max-age=3600',
      });
      if (req.method === 'HEAD') return res.end();
      const stream = createReadStream(INSTALLER_PATH);
      stream.on('error', () => res.destroy());
      return stream.pipe(res);
    }

    if (req.method === 'GET' && pathname === '/health') {
      return json(res, 200, { ok: true, enabled: runtime.enabled, keys: runtime.keys.length });
    }

    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      res.write(`retry: 2000\n\n`);
      res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
      runtime.clients.add(res);
      const beat = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(beat);
        }
      }, 25_000);
      req.on('close', () => {
        clearInterval(beat);
        runtime.clients.delete(res);
      });
      return undefined;
    }

    if (req.method === 'POST' && pathname === '/api/rotation') {
      const body = JSON.parse((await readBody(req)) || '{}');
      runtime.enabled = Boolean(body.enabled);
      pushEvent(runtime.enabled ? 'Rodízio ativado' : 'Rodízio pausado', runtime.enabled ? 'good' : 'info');
      broadcast();
      return json(res, 200, snapshot());
    }

    if (req.method === 'POST' && pathname === '/api/keys') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const lines = String(body.keys || '')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => {
          const [maybeLabel, rest] = line.split('=');
          if (rest) return { label: maybeLabel.trim(), key: rest.trim() };
          return { key: line };
        });

      if (!lines.length) return json(res, 400, { error: 'Nenhuma chave informada' });

      await mkdir(DATA_DIR, { recursive: true });
      await writeFile(KEYS_FILE, JSON.stringify({ keys: lines }, null, 2) + '\n', 'utf8');
      await loadKeys();
      pushEvent(`${lines.length} chave(s) salva(s) em keys.json`, 'good');
      broadcast();
      return json(res, 200, snapshot());
    }

    if (req.method === 'POST' && pathname === '/api/reset') {
      runtime.totalRequests = 0;
      runtime.totalFailures = 0;
      runtime.switched = 0;
      runtime.keys.forEach((k) => {
        k.uses = 0;
        k.failures = 0;
        k.dead = false;
        k.cooldownUntil = 0;
        k.lastLatency = null;
        k.lastStatus = null;
      });
      pushEvent('Estatísticas zeradas', 'info');
      broadcast();
      return json(res, 200, snapshot());
    }

    if (req.method === 'POST' && (pathname === '/v1/messages' || pathname === '/api/messages')) {
      const raw = await readBody(req);
      let body;
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        return json(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'JSON inválido' } });
      }

      if (!Array.isArray(body.messages)) {
        return json(res, 400, {
          type: 'error',
          error: { type: 'invalid_request_error', message: 'Campo "messages" é obrigatório' },
        });
      }
      if (body.stream) {
        return json(res, 400, {
          type: 'error',
          error: { type: 'invalid_request_error', message: 'Streaming ainda não é suportado pelo rodízio' },
        });
      }

      const result = await dispatch(body);
      res.writeHead(result.status, {
        'content-type': 'application/json; charset=utf-8',
        'x-rodizio-key': result.key ? result.key.label : 'none',
        'x-rodizio-demo': String(runtime.demo),
        'cache-control': 'no-store',
      });
      return res.end(result.text);
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(res, pathname);
    }

    res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' }).end('Método não permitido');
  } catch (err) {
    console.error('[rodízio] erro:', err);
    if (!res.headersSent) json(res, 500, { error: String(err.message || err) });
    else res.end();
  }
  return undefined;
});

/**
 * Sobe o servidor. Usado pelo `npm start` e pelo app de desktop (Electron),
 * que passa port 0 para pegar uma porta livre.
 */
export async function startServer({ port = PORT, host = HOST, log = true } = {}) {
  await loadKeys();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const actual = server.address();
  const shown = typeof actual === 'object' && actual ? actual.port : port;
  if (log) {
    console.log(`\n  Craude Ultra Farm · http://localhost:${shown}`);
    console.log(`  Modo: ${runtime.demo ? 'demonstração (sem chaves reais)' : 'real'} · ${runtime.keys.length} chave(s)`);
    console.log(`  Proxy compatível: POST http://localhost:${shown}/v1/messages\n`);
  }
  return server;
}

export { server };

// rodando direto (npm start) ele sobe sozinho; importado pelo Electron, não
if (!process.env.CRAUDE_EMBED) {
  await startServer({ log: true });
}
