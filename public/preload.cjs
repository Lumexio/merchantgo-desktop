const { contextBridge, ipcRenderer } = require('electron');

// The only bridge the page gets: answer the window's close request (to warn about unsynced sales) and close it.
contextBridge.exposeInMainWorld('merchantGoDesktop', {
  onCloseRequested: (listener) => {
    const handler = () => listener();
    ipcRenderer.on('close-requested', handler);
    ipcRenderer.send('close-guard-ready');
    return () => ipcRenderer.removeListener('close-requested', handler);
  },
  closeWindow: () => ipcRenderer.send('close-window'),
});
