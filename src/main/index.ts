import { app, BrowserWindow, ipcMain } from 'electron';
import { join } from 'node:path';
import type { AuthEvent, AuthRequest, ProfileInput, ProfileUpdateInput } from '../shared/types';
import { AuthAutomationService } from './services/authAutomation';
import { OtpService } from './services/otpService';
import { ProfileStore } from './services/profileStore';

let mainWindow: BrowserWindow | null = null;

const profileStore = new ProfileStore();
const otpService = new OtpService();
const authAutomation = new AuthAutomationService(profileStore, otpService, sendAuthEvent);

function sendAuthEvent(event: AuthEvent): void {
  const targetWindow = mainWindow;

  if (!targetWindow || targetWindow.isDestroyed()) {
    return;
  }

  const { webContents } = targetWindow;

  if (webContents.isDestroyed()) {
    return;
  }

  try {
    webContents.send('auth:event', event);
  } catch (error) {
    console.warn(`Skipped auth event because the renderer frame is unavailable: ${errorMessage(error)}`);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 420,
    height: 690,
    minWidth: 396,
    minHeight: 640,
    maxWidth: 520,
    maxHeight: 840,
    title: 'AutoMater',
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    fullscreenable: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow = window;

  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null;
    }
  });

  window.webContents.on('render-process-gone', (_event, details) => {
    console.warn(`Renderer process exited: ${details.reason}.`);
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('profiles:list', () => profileStore.list());
  ipcMain.handle('profiles:create', (_event, input: ProfileInput) => profileStore.create(input));
  ipcMain.handle('profiles:update', (_event, input: ProfileUpdateInput) => profileStore.update(input));
  ipcMain.handle('profiles:delete', async (_event, id: string) => {
    await profileStore.delete(id);
    return { ok: true as const };
  });

  ipcMain.handle('auth:start', (_event, request: AuthRequest) => authAutomation.start(request));
  ipcMain.handle('auth:cancel', async () => {
    await authAutomation.cancel();
    return { ok: true as const };
  });
  ipcMain.handle('auth:status', () => authAutomation.getState());
  ipcMain.handle('auth:submit-manual-otp', (_event, otp: string) => {
    authAutomation.submitManualOtp(otp);
    return { ok: true as const };
  });
}

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) {
      return;
    }

    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }

    mainWindow.focus();
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    createWindow();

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

  app.on('before-quit', () => {
    void authAutomation.cancel().catch((error) => {
      console.warn(`Failed to cancel active auth run during shutdown: ${errorMessage(error)}`);
    });
  });
}
