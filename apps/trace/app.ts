import { defineApp } from '../../core/app';

export const trace = defineApp({
  id: 'trace',
  name: 'Trace',
  // A pulse line.
  icon: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
  shortcuts: [
    { name: 'toggle', title: 'Show or hide', keys: ['Alt+Shift+T'] },
    { name: 'save', title: 'Save a trace of what just happened', keys: ['Alt+Shift+M'] },
  ],
  menu: 'toggle',
  windows: { trace: 'renderer' },
});
