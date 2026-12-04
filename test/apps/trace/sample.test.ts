import { expect, test } from 'bun:test';
import {
  appName,
  gaps,
  macheteTotal,
  parsePs,
  report,
  sampleLine,
  summarize,
} from '../../../apps/trace/sample';

// Real `ps -axo pid=,ppid=,rss=,%cpu=,args=` lines: Machete and its children, Chrome's helpers, WindowServer, Slack.
const PS = `
  100     1  65536   0.3 /Applications/Machete.app/Contents/MacOS/Machete --remote-debugging-port=9333
  101   100 251904   1.0 /Applications/Machete.app/Contents/Frameworks/Machete Helper.app/Contents/MacOS/Machete Helper --type=gpu-process --gpu-preferences=x
  102   100  18432   3.0 /Applications/Machete.app/Contents/MacOS/machete-native serve --exclude-pid 100
  103   100  23552   0.0 /Applications/Machete.app/Contents/Frameworks/Machete Helper (Renderer).app/Contents/MacOS/Machete Helper (Renderer) --type=renderer
  200     1 1048576  40.0 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
  201   200 3145728  60.5 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/1/Helpers/Google Chrome Helper (Renderer).app/Contents/MacOS/Google Chrome Helper (Renderer) --type=renderer
  300     1 245760  87.2 /System/Library/PrivateFrameworks/SkyLight.framework/Versions/A/Resources/WindowServer -daemon
  400     1 512000   2.0 /Applications/Slack.app/Contents/MacOS/Slack
  500     1   2048   0.0 /usr/sbin/cfprefsd agent
  600   100   1024   0.0 /bin/ps -axo pid=,ppid=,rss=,%cpu=,args=
garbage line
`;

const sample = (at: number, lagMs = 0) =>
  summarize({ procs: parsePs(PS), mainPid: 100, at, lagMs, freeMB: 80_000, totalMB: 98_304 });

test('parses every process line and skips the rest', () => {
  const procs = parsePs(PS);
  expect(procs.length).toBe(9);
  expect(procs[1]).toEqual({
    pid: 101,
    ppid: 100,
    mb: 246,
    cpu: 1,
    args: '/Applications/Machete.app/Contents/Frameworks/Machete Helper.app/Contents/MacOS/Machete Helper --type=gpu-process --gpu-preferences=x',
  });
});

test('names a process by its app, or by its program', () => {
  expect(appName(parsePs(PS)[5]!.args)).toBe('Google Chrome');
  expect(appName(parsePs(PS)[6]!.args)).toBe('WindowServer');
  expect(appName('/usr/sbin/cfprefsd agent')).toBe('cfprefsd');
});

test("Machete's processes are its main one and its children, each by kind", () => {
  const s = sample(0);
  expect(s.machete.map((p) => p.kind)).toEqual(['main', 'gpu-process', 'helper', 'renderer']);
  expect(Math.round(macheteTotal(s).mb)).toBe(64 + 246 + 18 + 23);
  expect(macheteTotal(s).cpu).toBeCloseTo(4.3);
});

test('Chrome sums all its helpers; the top list leaves Machete out', () => {
  const s = sample(0);
  expect(s.chrome).toEqual({ mb: 4096, cpu: 100.5 });
  expect(s.windowServer).toEqual({ mb: 240, cpu: 87.2 });
  expect(s.top.map((t) => t.name)).toEqual(['Google Chrome', 'Slack', 'WindowServer', 'cfprefsd']);
});

test('a late wake-up is a stall in the line', () => {
  expect(sampleLine(sample(0, 120))).toContain('lag 120ms');
  expect(sampleLine(sample(0, 4_200))).toContain('MACHETE STALLED 4.2s');
});

test('missing samples show as a gap', () => {
  const list = [sample(0), sample(5_000), sample(65_000), sample(70_000)];
  expect(gaps(list, 5_000)).toHaveLength(1);
  expect(gaps(list, 5_000)[0]).toContain('(60 s)');
  expect(gaps(list.slice(0, 2), 5_000)).toEqual([]);
});

test('the saved trace has the peak, the heaviest apps, every sample and the log', () => {
  const text = report({ savedAt: 70_000, samples: [sample(0), sample(5_000)], everyMs: 5_000, log: 'a\nb' });
  expect(text).toContain('Samples: 2, every 5 s.');
  expect(text).toContain("Machete's peak: 351 MB");
  expect(text).toContain('  Google Chrome: 4.0 GB 101%');
  expect(text).toContain('Gaps:\n  none');
  expect(text.endsWith('a\nb')).toBe(true);
});
