'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // ── System checks ──────────────────────────────────────────────────────────
  checkAdmin:        () => ipcRenderer.invoke('check-admin'),
  checkPrerequisites:() => ipcRenderer.invoke('check-prerequisites'),

  // ── Single-mode setup ──────────────────────────────────────────────────────
  runSetup:   (params) => ipcRenderer.send('run-setup', params),
  onSetupLine:(cb) => { const h = (_e, d) => cb(d); ipcRenderer.on('setup-line', h); return () => ipcRenderer.removeListener('setup-line', h); },
  onSetupDone:(cb) => { const h = (_e, d) => cb(d); ipcRenderer.on('setup-done', h); return () => ipcRenderer.removeListener('setup-done', h); },

});
