const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Device connection
  adbCheck: () => ipcRenderer.invoke('adb:check'),
  adbGetPath: () => ipcRenderer.invoke('adb:get-path'),
  adbSetPath: () => ipcRenderer.invoke('adb:set-path'),
  adbDevices: () => ipcRenderer.invoke('adb:devices'),
  adbConnect: (target) => ipcRenderer.invoke('adb:connect', target),
  adbDisconnect: (target) => ipcRenderer.invoke('adb:disconnect', target),
  adbShell: (target, cmd) => ipcRenderer.invoke('adb:shell', target, cmd),

  // Device management
  deviceList: () => ipcRenderer.invoke('device:list'),
  deviceAdd: (name, ip) => ipcRenderer.invoke('device:add', name, ip),
  deviceRemove: (name) => ipcRenderer.invoke('device:remove', name),

  // Status
  deviceStatus: (target) => ipcRenderer.invoke('device:status', target),

  // Logs
  logsPull: (target) => ipcRenderer.invoke('logs:pull', target),
  logsPullCustom: (target, remotePaths, localDir) => ipcRenderer.invoke('logs:pull:custom', target, remotePaths, localDir),
  logsRead: (target, filename) => ipcRenderer.invoke('logs:read', target, filename),
  logsList: (target) => ipcRenderer.invoke('logs:list', target),

  // Results
  resultsRead: (target, scriptName) => ipcRenderer.invoke('results:read', target, scriptName),
  onPullProgress: (callback) => {
    const handler = (_e, data) => callback(data);
    ipcRenderer.on('logs:pull:progress', handler);
    return () => ipcRenderer.removeListener('logs:pull:progress', handler);
  },

  // Control
  deviceKill: (target, pid) => ipcRenderer.invoke('device:kill', target, pid),
  processQuery: (target, pid) => ipcRenderer.invoke('process:query', target, pid),
  testStart: (target, scriptName) => ipcRenderer.invoke('test:start', target, scriptName),

  // Scripts
  scriptsList: (deviceName, ext) => ipcRenderer.invoke('scripts:list', deviceName, ext),
  scriptImport: (deviceName) => ipcRenderer.invoke('script:import', deviceName),

  // Python
  pyGetPath: () => ipcRenderer.invoke('py:get-path'),
  pySetPath: () => ipcRenderer.invoke('py:set-path'),
  pyCheck: () => ipcRenderer.invoke('py:check'),
  scriptPush: (target, scriptName) => ipcRenderer.invoke('script:push', target, scriptName),
  scriptDelete: (target, scriptName) => ipcRenderer.invoke('script:delete', target, scriptName),
  scriptCheck: (target, scriptName) => ipcRenderer.invoke('script:check', target, scriptName),

  // System
  shellOpen: (dirPath) => ipcRenderer.invoke('shell:open', dirPath),
});
