const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("airthrow", {
  openSignal: (address) => ipcRenderer.invoke("open-signal", address),
  sendSignal: (message) => ipcRenderer.invoke("send-signal", message),
  closeSignal: () => ipcRenderer.invoke("close-signal"),
  onSignal: (callback) => {
    const handler = (_, type, value) => callback(type, value);
    ipcRenderer.on("signal-event", handler);
    return () => ipcRenderer.removeListener("signal-event", handler);
  },
  discoverHosts: () => ipcRenderer.invoke("discover-hosts"),
  chooseSaveLocation: () => ipcRenderer.invoke("choose-save-location"),
  previewReceived: (location) =>
    ipcRenderer.invoke("preview-received", location),
  revealReceived: (location) => ipcRenderer.invoke("reveal-received", location),
  receiveBegin: (name) => ipcRenderer.invoke("receive-begin", name),
  receiveChunk: (id, bytes) => ipcRenderer.invoke("receive-chunk", id, bytes),
  receiveEnd: (id, ok) => ipcRenderer.invoke("receive-end", id, ok),
  chooseFiles: () => ipcRenderer.invoke("choose-files"),
  readFileChunk: (id, offset, length) =>
    ipcRenderer.invoke("read-file-chunk", id, offset, length),
  onFiles: (callback) =>
    ipcRenderer.on("selected-files", (_, files) => callback(files)),
  identity: () => ipcRenderer.invoke("identity"),
  notify: (title, body) => ipcRenderer.invoke("notify", title, body),
  settings: () => ipcRenderer.invoke("get-settings"),
  setSetting: (key, value) => ipcRenderer.invoke("set-setting", key, value),
  setCatchActive: (enabled) => ipcRenderer.invoke("catch-active", enabled),
  showCaught: () => ipcRenderer.invoke("show-caught"),
  onPause: (callback) =>
    ipcRenderer.on("pause-camera", (_, all) => callback(all)),
});
