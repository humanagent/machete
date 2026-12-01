// Exposes the window's bridge as `window.app`. Nothing else from Node or Electron reaches the page.
import { contextBridge, ipcRenderer } from 'electron';
import { listen } from '../../../core/preload/listen';
import { CHANNELS, type VideoBridge, type VideoState } from '../ipc';

const bridge: VideoBridge = {
  onState: listen<VideoState>(CHANNELS.state),
  send: (command) => ipcRenderer.send(CHANNELS.command, command),
};

contextBridge.exposeInMainWorld('app', bridge);
