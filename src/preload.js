'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tft', {
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  onModel: (cb) => ipcRenderer.on('model', (_e, m) => cb(m)),
  getState: () => ipcRenderer.invoke('get-state'),
  getModel: () => ipcRenderer.invoke('get-model'),
  refreshData: () => ipcRenderer.invoke('refresh-data'),
  pin: (id) => ipcRenderer.invoke('pin', id),
  unpin: (id) => ipcRenderer.invoke('unpin', id),
  setActivePinned: (i) => ipcRenderer.invoke('set-active-pinned', i),
  nextPlan: (dir) => ipcRenderer.invoke('next-plan', dir),
  toggleCheck: (compId, unit) => ipcRenderer.invoke('toggle-check', compId, unit),
  resetChecklist: () => ipcRenderer.invoke('reset-checklist'),
  recommend: (input) => ipcRenderer.invoke('recommend', input),
  rollCalc: (params) => ipcRenderer.invoke('roll-calc', params),
  overlayToggle: () => ipcRenderer.invoke('overlay-toggle'),
  overlayInteractive: (on) => ipcRenderer.invoke('overlay-interactive', on),
  overlayHide: () => ipcRenderer.invoke('overlay-hide'),
  overlayHover: (on) => ipcRenderer.invoke('overlay-hover', on),
  quit: () => ipcRenderer.invoke('quit'),
  overlayOpacity: (v) => ipcRenderer.invoke('overlay-opacity', v),
  setAutoShow: (on) => ipcRenderer.invoke('set-auto-show', on),
  clearHistory: () => ipcRenderer.invoke('clear-history'),
  restartToUpdate: () => ipcRenderer.invoke('restart-to-update'),
  openReleasePage: () => ipcRenderer.invoke('open-release-page'),
});
