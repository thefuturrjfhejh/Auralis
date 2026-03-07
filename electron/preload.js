const { contextBridge, ipcRenderer } = require("electron");

function exposeListener(channel, callback) {
  const wrapped = () => callback();
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

contextBridge.exposeInMainWorld("auralis", {
  getConfig: () => ipcRenderer.invoke("app:get-config"),
  getLanguages: () => ipcRenderer.invoke("app:get-languages"),
  openControlCenter: () => ipcRenderer.invoke("app:open-control-center"),
  updateConfig: (patch) => ipcRenderer.invoke("app:update-config", patch),
  getHealthStatus: () => ipcRenderer.invoke("health:get-status"),
  testApiHealth: () => ipcRenderer.invoke("health:test-api"),
  reportMicHealth: (payload) => ipcRenderer.invoke("health:report-mic", payload),
  transcribe: (payload) => ipcRenderer.invoke("dictation:transcribe", payload),
  commit: (payload) => ipcRenderer.invoke("dictation:commit", payload),
  showIsland: () => ipcRenderer.invoke("dictation:show"),
  setOverlayMode: (mode) => ipcRenderer.invoke("overlay:set-mode", mode),
  cancel: () => ipcRenderer.invoke("dictation:cancel"),
  hide: () => ipcRenderer.send("overlay:hide"),
  onHotkeyStart: (callback) => exposeListener("dictation:start-recording", callback),
  onHotkeyPressed: (callback) => exposeListener("dictation:hotkey-pressed", callback),
  onQuickHotkeyStart: (callback) => exposeListener("dictation:quick-start-recording", callback),
  onQuickHotkeyPressed: (callback) => exposeListener("dictation:quick-hotkey-pressed", callback),
  onQuickHoldReleased: (callback) => exposeListener("dictation:quick-hold-released", callback),
  onQuickHoldCancelled: (callback) => exposeListener("dictation:quick-hold-cancelled", callback),
  onLanguageShortcutApplied: (callback) => {
    const wrapped = (_event, payload) => callback(payload);
    ipcRenderer.on("language:shortcut-applied", wrapped);
    return () => ipcRenderer.removeListener("language:shortcut-applied", wrapped);
  },
  onHealthUpdated: (callback) => {
    const wrapped = (_event, health) => callback(health);
    ipcRenderer.on("health:updated", wrapped);
    return () => ipcRenderer.removeListener("health:updated", wrapped);
  },
  onConfigUpdated: (callback) => {
    const wrapped = (_event, config) => callback(config);
    ipcRenderer.on("config:updated", wrapped);
    return () => ipcRenderer.removeListener("config:updated", wrapped);
  }
});
