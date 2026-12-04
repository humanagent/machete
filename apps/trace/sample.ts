// What one trace sample is, read from `ps`: Machete's own processes, Chrome, WindowServer and the heaviest of the rest.
// Pure, so it is tested without a Mac.

export interface Proc {
  readonly pid: number;
  readonly ppid: number;
  readonly mb: number;
  readonly cpu: number;
  readonly args: string;
}

export interface Usage {
  readonly mb: number;
  readonly cpu: number;
}

export interface Sample {
  /** Epoch ms. */
  readonly at: number;
  /** How late the sampler woke up: Machete's main process was busy (or stuck) for that long. */
  readonly lagMs: number;
  readonly freeMB: number;
  readonly totalMB: number;
  /** Machete's processes by kind: main, helper (transcription and screenshots), gpu-process, renderer… */
  readonly machete: ReadonlyArray<Usage & { readonly kind: string; readonly pid: number }>;
  readonly chrome: Usage;
  readonly windowServer: Usage;
  /** The heaviest other apps, by memory. */
  readonly top: ReadonlyArray<Usage & { readonly name: string }>;
}

/** The command whose output `parsePs` reads. */
export const PS_ARGS = ['-axo', 'pid=,ppid=,rss=,%cpu=,args='] as const;

/** What the sampler itself runs: not part of what it measures. */
const OWN = ['/bin/ps ', '/usr/bin/memory_pressure'];

export const parsePs = (text: string): ReadonlyArray<Proc> =>
  text.split('\n').flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+(.*)$/.exec(line);
    if (!m || OWN.some((own) => m[5]!.startsWith(own))) return [];
    return [
      { pid: Number(m[1]), ppid: Number(m[2]), mb: Number(m[3]) / 1024, cpu: Number(m[4]), args: m[5]! },
    ];
  });

/** The app a process belongs to: "Google Chrome" for every Chrome helper, else the program's name. */
export const appName = (args: string): string => {
  const bundle = /\/([^/]+)\.app\//.exec(args);
  if (bundle) return bundle[1]!;
  const program = args.split(' ')[0] ?? args;
  return program.split('/').at(-1) ?? program;
};

const kindOf = (p: Proc, mainPid: number): string => {
  if (p.pid === mainPid) return 'main';
  if (p.args.includes('machete-native')) return 'helper';
  return /--type=([a-z-]+)/.exec(p.args)?.[1] ?? 'other';
};

const sum = (list: ReadonlyArray<Usage>): Usage => ({
  mb: list.reduce((n, p) => n + p.mb, 0),
  cpu: list.reduce((n, p) => n + p.cpu, 0),
});

/** Machete's main process and everything it started, at any depth. */
const familyOf = (procs: ReadonlyArray<Proc>, mainPid: number): ReadonlySet<number> => {
  const family = new Set([mainPid]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of procs) {
      if (!family.has(p.pid) && family.has(p.ppid)) {
        family.add(p.pid);
        grew = true;
      }
    }
  }
  return family;
};

export const summarize = (input: {
  readonly procs: ReadonlyArray<Proc>;
  readonly mainPid: number;
  readonly at: number;
  readonly lagMs: number;
  readonly freeMB: number;
  readonly totalMB: number;
  readonly topCount?: number;
}): Sample => {
  const family = familyOf(input.procs, input.mainPid);
  const mine = input.procs.filter((p) => family.has(p.pid));
  const others = input.procs.filter((p) => !family.has(p.pid));
  const byApp = new Map<string, Array<Proc>>();
  for (const p of others) {
    const name = appName(p.args);
    byApp.set(name, [...(byApp.get(name) ?? []), p]);
  }
  const usage = (name: string) => sum(byApp.get(name) ?? []);
  return {
    at: input.at,
    lagMs: Math.max(0, Math.round(input.lagMs)),
    freeMB: Math.round(input.freeMB),
    totalMB: Math.round(input.totalMB),
    machete: mine.map((p) => ({ kind: kindOf(p, input.mainPid), pid: p.pid, mb: p.mb, cpu: p.cpu })),
    chrome: usage('Google Chrome'),
    windowServer: usage('WindowServer'),
    top: [...byApp.entries()]
      .map(([name, list]) => ({ name, ...sum(list) }))
      .sort((a, b) => b.mb - a.mb)
      .slice(0, input.topCount ?? 5),
  };
};

export const macheteTotal = (s: Sample): Usage => sum(s.machete);

const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (ms: number): string => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

const mb = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(1)} GB` : `${Math.round(n)} MB`);
const cpu = (n: number) => `${Math.round(n)}%`;
const usage = (u: Usage) => `${mb(u.mb)} ${cpu(u.cpu)}`;

/** One line per sample, the same columns every time, so a jump stands out. */
export const sampleLine = (s: Sample): string => {
  const kinds = s.machete.map((p) => `${p.kind} ${usage(p)}`).join(', ');
  return [
    clock(s.at),
    `machete ${usage(macheteTotal(s))} (${kinds})`,
    `chrome ${usage(s.chrome)}`,
    `windowserver ${usage(s.windowServer)}`,
    `free ${mb(s.freeMB)}/${mb(s.totalMB)}`,
    s.lagMs >= 1000 ? `MACHETE STALLED ${(s.lagMs / 1000).toFixed(1)}s` : `lag ${s.lagMs}ms`,
  ].join(' | ');
};

/** Seconds missing between two samples taken every `everyMs`: Machete wasn't running, or was stuck. */
export const gaps = (samples: ReadonlyArray<Sample>, everyMs: number): ReadonlyArray<string> =>
  samples.flatMap((s, i) => {
    const before = samples[i - 1];
    if (!before || s.at - before.at < everyMs * 3) return [];
    return [
      `no samples from ${clock(before.at)} to ${clock(s.at)} (${Math.round((s.at - before.at) / 1000)} s)`,
    ];
  });

/** The saved trace: when it was marked, the samples, the gaps, the heaviest apps at the end, and Machete's log. */
export const report = (input: {
  readonly savedAt: number;
  readonly samples: ReadonlyArray<Sample>;
  readonly everyMs: number;
  readonly log: string;
}): string => {
  const last = input.samples.at(-1);
  const peak = input.samples.reduce<Sample | undefined>(
    (best, s) => (!best || macheteTotal(s).mb > macheteTotal(best).mb ? s : best),
    undefined,
  );
  const found = gaps(input.samples, input.everyMs);
  const lines = [
    `Machete trace, saved ${new Date(input.savedAt).toString()}`,
    '',
    `Samples: ${input.samples.length}, every ${input.everyMs / 1000} s.`,
    peak ? `Machete's peak: ${mb(macheteTotal(peak).mb)} at ${clock(peak.at)}.` : 'No samples.',
    ...(last
      ? ['', 'Heaviest apps at the last sample:', ...last.top.map((t) => `  ${t.name}: ${usage(t)}`)]
      : []),
    '',
    'Gaps:',
    ...(found.length === 0 ? ['  none'] : found.map((g) => `  ${g}`)),
    '',
    'Samples:',
    ...input.samples.map(sampleLine),
    '',
    "Machete's log (last lines):",
    input.log,
  ];
  return lines.join('\n');
};
