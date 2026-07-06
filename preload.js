const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  selectFile: (options) => ipcRenderer.invoke('show-open-dialog', options),
  selectSavePath: (options) => ipcRenderer.invoke('show-save-dialog', options),
  convertDdsToPng: (ddsPath) => ipcRenderer.invoke('convert-dds-to-png', ddsPath),
  loadFileAsDataUrl: (filePath) => ipcRenderer.invoke('load-file-as-data-url', filePath),
  savePng: (payload) => ipcRenderer.invoke('save-png', payload),
  saveDds: (payload) => ipcRenderer.invoke('save-dds', payload),
  getTexconvStatus: () => ipcRenderer.invoke('get-texconv-status'),
  retryDownload: () => ipcRenderer.invoke('retry-download'),
  onTexconvStatus: (callback) => {
    const listener = (event, data) => callback(data);
    ipcRenderer.on('texconv-status', listener);
    return () => ipcRenderer.removeListener('texconv-status', listener);
  }
});
