// All that the page can say to the app: three words, with nothing beside them. No address, file or version goes this way.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("stockDeskApp", {
  look: () => ipcRenderer.invoke("update-look"),
  restart: () => ipcRenderer.invoke("update-restart"),
  howFar: () => ipcRenderer.invoke("update-how-far"),
});
