// All that the page can say to the app: four words with nothing beside them, and a bug report. No address, file or version goes this way.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("stockDeskApp", {
  look: () => ipcRenderer.invoke("update-look"),
  restart: () => ipcRenderer.invoke("update-restart"),
  howFar: () => ipcRenderer.invoke("update-how-far"),
  reports: () => ipcRenderer.invoke("report-open"),
  report: report => ipcRenderer.invoke("report-send", report),
});
