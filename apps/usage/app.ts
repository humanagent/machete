import { defineApp } from '../../core/app';

export const usage = defineApp({
  id: 'usage',
  name: 'Usage',
  // A gauge.
  icon: '<path d="M4 17a8.5 8.5 0 1 1 16 0"/><path d="M12 14l4-5"/>',
  shortcuts: [],
  settings: [
    {
      name: 'show',
      title: 'Claude and Codex usage',
      hint: 'How much of the week each plan has used, at the top of the menu. Off, it asks nothing.',
      general: true,
      kind: 'toggle',
    },
  ],
});
