const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("devlabRuntime", {
  isDesktop: true,
  getStatus: () => ipcRenderer.invoke("runtime:status"),
  runLocal: (payload) => ipcRenderer.invoke("runtime:run-local", payload),
});
