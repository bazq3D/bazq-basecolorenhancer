const { app, BrowserWindow, ipcMain, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const https = require('https');
const os = require('os');

// Debug mode configuration
const DEBUG = true;
function dbg(msg) {
  if (DEBUG) {
    console.log(`[bazq-basecolorenhancer] DEBUG: ${msg}`);
  }
}

let mainWindow = null;
const binDir = path.join(__dirname, 'bin');
const texconvPath = path.join(binDir, 'texconv.exe');
const tempDir = path.join(os.tmpdir(), 'bazq-basecolorenhancer');

// Ensure directories exist
if (!fs.existsSync(binDir)) {
  fs.mkdirSync(binDir, { recursive: true });
}
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

// Download status state
let texconvReady = fs.existsSync(texconvPath);
let downloadPercent = 0;
let isDownloading = false;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 1020,
    minHeight: 700,
    title: "bazq - Base Color Enhancer",
    backgroundColor: '#121214',
    icon: nativeImage.createFromPath(path.join(__dirname, 'cobra_magic_icon.png')),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Remove default menu
  mainWindow.setMenu(null);

  // In development, load the Vite local server.
  // In production, load the built dist/index.html.
  if (process.env.NODE_ENV === 'development' || !app.isPackaged) {
    mainWindow.loadURL('http://127.0.0.1:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('did-finish-load', () => {
    // Notify frontend of current texconv status on startup
    mainWindow.webContents.send('texconv-status', {
      ready: texconvReady,
      downloading: isDownloading,
      progress: downloadPercent
    });
  });
}

// Download texconv.exe from Microsoft DirectXTex GitHub releases
function downloadTexconv() {
  isDownloading = true;
  downloadPercent = 0;
  dbg("Starting download of texconv.exe...");

  const url = "https://github.com/microsoft/DirectXTex/releases/download/may2026/texconv.exe";

  function downloadUrl(targetUrl) {
    https.get(targetUrl, (response) => {
      // Handle redirects if any (301, 302, 307, 308)
      if ([301, 302, 307, 308].includes(response.statusCode)) {
        dbg(`Redirecting download to: ${response.headers.location}`);
        downloadUrl(response.headers.location);
        return;
      }

      if (response.statusCode !== 200) {
        handleDownloadError(new Error(`Failed to download: Status Code ${response.statusCode}`));
        return;
      }

      const file = fs.createWriteStream(texconvPath);
      const totalSize = parseInt(response.headers['content-length'], 10) || 0;
      let downloadedSize = 0;

      response.on('data', (chunk) => {
        downloadedSize += chunk.length;
        if (totalSize > 0) {
          downloadPercent = Math.round((downloadedSize / totalSize) * 100);
        } else {
          downloadPercent = -1; // Unknown size
        }
        
        if (mainWindow) {
          mainWindow.webContents.send('texconv-status', {
            ready: false,
            downloading: true,
            progress: downloadPercent
          });
        }
      });

      response.pipe(file);

      file.on('finish', () => {
        file.close();
        texconvReady = true;
        isDownloading = false;
        downloadPercent = 100;
        dbg("texconv.exe download complete and saved successfully.");
        if (mainWindow) {
          mainWindow.webContents.send('texconv-status', {
            ready: true,
            downloading: false,
            progress: 100
          });
        }
      });

      file.on('error', (fileErr) => {
        file.close();
        handleDownloadError(fileErr);
      });
    }).on('error', handleDownloadError);
  }

  function handleDownloadError(err) {
    dbg(`Error downloading texconv.exe: ${err.message}`);
    if (fs.existsSync(texconvPath)) {
      try {
        fs.unlinkSync(texconvPath);
      } catch (e) {
        dbg(`Failed to delete partial file: ${e.message}`);
      }
    }
    isDownloading = false;
    if (mainWindow) {
      mainWindow.webContents.send('texconv-status', {
        ready: false,
        downloading: false,
        error: `Download error: ${err.message}`
      });
    }
  }

  downloadUrl(url);
}

// Clean up temporary files on exit
app.on('will-quit', () => {
  dbg("Cleaning up temporary directory...");
  try {
    const files = fs.readdirSync(tempDir);
    for (const file of files) {
      fs.unlinkSync(path.join(tempDir, file));
    }
    fs.rmdirSync(tempDir);
  } catch (err) {
    dbg(`Clean up error: ${err.message}`);
  }
});

// App Lifecycle
app.whenReady().then(() => {
  createWindow();

  if (!texconvReady && !isDownloading) {
    downloadTexconv();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// IPC Handler: Check texconv status
ipcMain.handle('get-texconv-status', () => {
  return {
    ready: texconvReady,
    downloading: isDownloading,
    progress: downloadPercent
  };
});

// IPC Handler: Trigger texconv download manually if needed
ipcMain.handle('retry-download', () => {
  if (!texconvReady && !isDownloading) {
    downloadTexconv();
    return { status: "started" };
  }
  return { status: "already_running_or_ready" };
});

// IPC Handler: Open Dialog for File Selection
ipcMain.handle('show-open-dialog', async (event, options) => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, options);
  return result;
});

// IPC Handler: Save Dialog for File Destination
ipcMain.handle('show-save-dialog', async (event, options) => {
  if (!mainWindow) return null;
  const result = await dialog.showSaveDialog(mainWindow, options);
  return result;
});

// IPC Handler: Load file directly as base64 Data URL
ipcMain.handle('load-file-as-data-url', async (event, filePath) => {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File does not exist: ${filePath}`);
  }
  const data = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase().replace('.', '');
  const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${data.toString('base64')}`;
});

// IPC Handler: Convert DDS to PNG
ipcMain.handle('convert-dds-to-png', async (event, ddsPath) => {
  if (!texconvReady) {
    throw new Error("texconv.exe is not downloaded yet! Please wait.");
  }
  if (!fs.existsSync(ddsPath)) {
    throw new Error(`File does not exist: ${ddsPath}`);
  }

  dbg(`Converting DDS to PNG: ${ddsPath}`);

  return new Promise((resolve, reject) => {
    // texconv outputs the PNG file with the same base name in the temp directory
    const parsedPath = path.parse(ddsPath);
    const targetPngName = `${parsedPath.name}.png`;
    const targetPngPath = path.join(tempDir, targetPngName);

    // Call texconv
    // -ft png : File type PNG
    // -o tempDir : Output directory
    // -y : Overwrite existing
    const args = ['-ft', 'png', '-o', tempDir, '-y', ddsPath];

    execFile(texconvPath, args, (error, stdout, stderr) => {
      if (error) {
        dbg(`texconv error: ${error.message}\nStderr: ${stderr}`);
        reject(new Error(`DDS conversion error: ${error.message}`));
        return;
      }

      if (!fs.existsSync(targetPngPath)) {
        reject(new Error("Converted PNG file not found."));
        return;
      }

      // Read PNG as base64
      fs.readFile(targetPngPath, (readErr, data) => {
        if (readErr) {
          reject(readErr);
          return;
        }

        const base64Data = data.toString('base64');
        const dataUrl = `data:image/png;base64,${base64Data}`;

        // Async cleanup of the temp PNG
        fs.unlink(targetPngPath, (err) => {
          if (err) dbg(`Failed to clean up temp file: ${err.message}`);
        });

        resolve({
          dataUrl: dataUrl,
          width: 0, // Frontend will load it and read width/height
          height: 0
        });
      });
    });
  });
});

// IPC Handler: Export PNG
ipcMain.handle('save-png', async (event, { base64Data, outputPath }) => {
  dbg(`Saving PNG to: ${outputPath}`);
  return new Promise((resolve, reject) => {
    const rawData = base64Data.replace(/^data:image\/png;base64,/, "");
    fs.writeFile(outputPath, rawData, 'base64', (err) => {
      if (err) {
        reject(err);
      } else {
        resolve({ success: true });
      }
    });
  });
});

// IPC Handler: Export DDS
ipcMain.handle('save-dds', async (event, { base64Data, outputPath, format, mipmaps, quality, width, height }) => {
  if (!texconvReady) {
    throw new Error("texconv.exe is not downloaded yet! Please wait.");
  }
  
  dbg(`Exporting DDS format=${format} mipmaps=${mipmaps} quality=${quality} size=${width}x${height} to: ${outputPath}`);

  return new Promise((resolve, reject) => {
    // 1. Save base64 as temporary PNG
    const tempInputName = `temp_export_${Date.now()}.png`;
    const tempInputPath = path.join(tempDir, tempInputName);
    const rawData = base64Data.replace(/^data:image\/png;base64,/, "");

    fs.writeFile(tempInputPath, rawData, 'base64', (writeErr) => {
      if (writeErr) {
        reject(new Error(`Temporary file write error: ${writeErr.message}`));
        return;
      }

      // 2. Determine target output path of texconv
      const mipLevels = mipmaps ? '0' : '1';
      const args = [
        '-f', format,
        '-m', mipLevels,
        '-o', tempDir,
        '-y'
      ];

      // Add Quality parameter if specified
      if (quality === 'fast') {
        args.push('-q', 'f');
      } else if (quality === 'best') {
        args.push('-q', 'b');
      } else {
        args.push('-q', 'n');
      }

      // Add Resize parameters if specified
      if (width && height) {
        args.push('-w', width.toString(), '-h', height.toString());
      }

      args.push(tempInputPath);

      // Run texconv.exe
      execFile(texconvPath, args, (execErr, stdout, stderr) => {
        // Clean up temp input PNG immediately
        fs.unlink(tempInputPath, (err) => {
          if (err) dbg(`Failed to delete temp input file: ${err.message}`);
        });

        if (execErr) {
          dbg(`texconv export error: ${execErr.message}\nStderr: ${stderr}`);
          reject(new Error(`DDS compression error: ${execErr.message}`));
          return;
        }

        // Expected output name from texconv is based on input filename
        const generatedDdsPath = path.join(tempDir, tempInputName.replace('.png', '.dds'));

        if (!fs.existsSync(generatedDdsPath)) {
          reject(new Error("Failed to create compressed DDS file."));
          return;
        }

        // 3. Copy the generated DDS to the final destination selected by the user
        fs.copyFile(generatedDdsPath, outputPath, (copyErr) => {
          // Clean up temp DDS
          fs.unlink(generatedDdsPath, (err) => {
            if (err) dbg(`Failed to delete temp output file: ${err.message}`);
          });

          if (copyErr) {
            reject(new Error(`File copy error: ${copyErr.message}`));
          } else {
            resolve({ success: true });
          }
        });
      });
    });
  });
});
