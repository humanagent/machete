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
      title: 'Show in the menu bar',
      hint: 'How much of the week each Claude and Codex plan on this Mac has used. Off, it asks nothing.',
      kind: 'toggle',
    },
  ],
});
