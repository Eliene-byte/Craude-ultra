/**
 * Craude Ultra Farm — processo principal do app de desktop.
 *
 * - sobe o mesmo servidor local (porta livre em 127.0.0.1)
 * - abre a mini janela quadrada, sem barra de navegador, com fundo transparente
 * - responde à checagem real do Cloudflare WARP na máquina (IPC)
 */

import { app, BrowserWindow, ipcMain, Menu, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkInstalled } from './cloudflare.js';

// o servidor embutido não sobe sozinho: quem manda é este processo
process.env.CRAUDE_EMBED = '1';

const HERE = path.dirname(fileURLToPath(import.meta.url));

let mainWindow = null;
let server = null;

async function startLocalServer() {
  const { startServer } = await import('../server/index.js');
  server = await startServer({ port: 0, host: '127.0.0.1', log: false });
  const address = server.address();
  return typeof address === 'object' && address ? address.port : 0;
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 460,
    height: 540,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: true,
    title: 'Craude Ultra Farm',
    icon: path.join(HERE, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(HERE, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  Menu.setApplicationMenu(null);
  mainWindow.loadURL(`http://127.0.0.1:${port}/`);
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // links externos abrem no navegador do sistema, nunca dentro do app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

ipcMain.handle('cloudflare:status', () => checkInstalled());
ipcMain.on('window:close', () => mainWindow?.close());

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    // chaves ficam na pasta do usuário, não dentro do programa instalado
    process.env.CRAUDE_DATA_DIR ||= app.getPath('userData');
    const port = await startLocalServer();
    createWindow(port);
  });

  app.on('window-all-closed', () => {
    server?.close();
    app.quit();
  });
}
