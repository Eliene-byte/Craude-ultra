/**
 * Checagem real do cliente Cloudflare WARP na máquina.
 * Sem dependências de Electron: dá para testar com `node` puro.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';

function windowsRoots() {
  const roots = new Set();
  for (const key of ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'LOCALAPPDATA']) {
    const value = process.env[key];
    if (value) roots.add(value);
  }
  roots.add('C:\\Program Files');
  roots.add('C:\\Program Files (x86)');
  roots.add('C:\\ProgramData');
  return [...roots];
}

const RELATIVE = [
  'Cloudflare\\Cloudflare WARP\\warp-svc.exe',
  'Cloudflare\\Cloudflare WARP\\Cloudflare WARP.exe',
  'Cloudflare\\Cloudflare WARP\\warp-cli.exe',
];

/**
 * Procura os executáveis do cliente Cloudflare WARP.
 * @returns {{ installed: boolean, platform: string, path: string|null, reason?: string }}
 */
export function checkInstalled() {
  const platform = process.platform;

  if (platform !== 'win32') {
    return { installed: false, platform, path: null, reason: 'a checagem do Cloudflare WARP só existe no Windows' };
  }

  for (const root of windowsRoots()) {
    for (const relative of RELATIVE) {
      const candidate = path.join(root, relative);
      if (existsSync(candidate)) {
        return { installed: true, platform, path: candidate };
      }
    }
  }

  return { installed: false, platform, path: null };
}
