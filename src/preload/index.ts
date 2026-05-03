import { contextBridge, ipcRenderer } from 'electron';
import type {
  AuthEvent,
  AuthRequest,
  AuthRuntimeState,
  AutomaterApi,
  Profile,
  ProfileInput,
  ProfileUpdateInput
} from '../shared/types';

const api: AutomaterApi = {
  profilesList: () => ipcRenderer.invoke('profiles:list') as Promise<Profile[]>,
  profilesCreate: (input: ProfileInput) =>
    ipcRenderer.invoke('profiles:create', input) as Promise<Profile>,
  profilesUpdate: (input: ProfileUpdateInput) =>
    ipcRenderer.invoke('profiles:update', input) as Promise<Profile>,
  profilesDelete: (id: string) => ipcRenderer.invoke('profiles:delete', id) as Promise<{ ok: true }>,
  authStart: (request: AuthRequest) => ipcRenderer.invoke('auth:start', request),
  authCancel: () => ipcRenderer.invoke('auth:cancel') as Promise<{ ok: true }>,
  authStatus: () => ipcRenderer.invoke('auth:status') as Promise<AuthRuntimeState>,
  authSubmitManualOtp: (otp: string) =>
    ipcRenderer.invoke('auth:submit-manual-otp', otp) as Promise<{ ok: true }>,
  onAuthEvent: (handler: (event: AuthEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: AuthEvent): void => {
      handler(payload);
    };

    ipcRenderer.on('auth:event', listener);

    return () => {
      ipcRenderer.removeListener('auth:event', listener);
    };
  }
};

contextBridge.exposeInMainWorld('automater', api);
