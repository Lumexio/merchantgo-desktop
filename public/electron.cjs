const { app, BrowserWindow, ipcMain } = require('electron');
const { updateElectronApp } = require('update-electron-app');
const path = require('path');

// Installed builds update themselves from GitHub Releases; a dev run has nothing to update from.
if (app.isPackaged) updateElectronApp();

let mainWindow;
// The page asks before the window closes (sales may still be waiting to sync), once it has said it can answer.
let closeGuardReady = false;
let closing = false;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 950,
    minWidth: 1024,
    minHeight: 768,
    title: 'MerchantGo',
    backgroundColor: '#0c0d12', // ds-allow-hardcode: shown before the page's own theme loads
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  });

  // One page only: nothing may open new windows or replace the register with another site.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', event => event.preventDefault());

  mainWindow.on('close', event => {
    if (closing || !closeGuardReady) return;
    event.preventDefault();
    mainWindow.webContents.send('close-requested');
  });
  // A crashed or reloading page cannot answer, so the window must close normally until it asks again.
  mainWindow.webContents.on('render-process-gone', () => { closeGuardReady = false; });
  // Only a navigation that really replaced the page (a reload) counts; a cancelled one, such as a dropped file
  // that will-navigate blocks, leaves the page and its close prompt in place.
  mainWindow.webContents.on('did-navigate', () => { closeGuardReady = false; });

  const devUrl = 'http://localhost:5173';
  const prodPath = path.join(__dirname, '../dist/index.html');

  if (process.env.VITE_DEV) {
    mainWindow.loadURL(devUrl).catch(() => mainWindow.loadFile(prodPath));
  } else {
    mainWindow.loadFile(prodPath);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    closeGuardReady = false;
    closing = false;
  });
}

ipcMain.on('close-guard-ready', () => { closeGuardReady = true; });
ipcMain.on('close-window', () => {
  closing = true;
  mainWindow?.close();
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
