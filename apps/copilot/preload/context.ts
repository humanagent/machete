// Exposes the context panel's bridge as `window.context`.
import { contextBridge, ipcRenderer } from 'electron';
import { Channels } from '../../../core/channels';
import { exposeGhost } from '../../../core/preload/ghost';
import { listen } from '../../../core/preload/listen';
import type { ContextBridge, ContextShown } from '../ipc';

const bridge: ContextBridge = {
  onState: listen<ContextShown>(Channels.contextState),
  request: (request) => ipcRenderer.invoke(Channels.contextRequest, request),
};

contextBridge.exposeInMainWorld('context', bridge);
exposeGhost();
