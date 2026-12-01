import { defineApp } from '../../core/app';

export const video = defineApp({
  id: 'video',
  name: 'Video',
  icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5v5l4.5-2.5z"/>',
  shortcuts: [
    { name: 'toggle', title: 'Show and play, or pause and hide', keys: ['Shift+CommandOrControl+R'] },
  ],
  menu: 'toggle',
  windows: { video: 'renderer' },
});
