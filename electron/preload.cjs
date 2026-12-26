/**
 * Ponte segura entre a página e o app de desktop.
 * A página só vê o que estiver exposto aqui.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('craudeDesktop', {
  isDesktop: true,
  platform: process.platform,
  cloudflareStatus: () => ipcRenderer.invoke('cloudflare:status'),
  close: () => ipcRenderer.send('window:close'),
});
