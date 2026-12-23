const { app, BrowserWindow } = require('electron');
const url = new URL(process.env.DESK_URL);
if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') throw Error('Loopback only');
let window;
app.whenReady().then(() => {
  window = new BrowserWindow({width:1440, height:900, useContentSize:true, autoHideMenuBar:true});
  window.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  window.loadURL(url.href);
});
app.on('window-all-closed', () => app.quit());
