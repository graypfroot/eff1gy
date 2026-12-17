// long jobs get done in small bites, so the window keeps drawing, shows how far along it is, and cancel still works
export interface Step {
  at: number;
  total: number;
  name?: string;
}

export interface Job extends Step {
  title: string;
  cancel: () => void;
}

const BITE = 20;
const QUICK = 150;

let job: Job | null = null;
let running = false;
const watchers = new Set<() => void>();

export const currentJob = () => job;
export function watchJob(fn: () => void) {
  watchers.add(fn);
  return () => void watchers.delete(fn);
}

function show(next: Job | null) {
  if (next === job) return;
  job = next;
  watchers.forEach((fn) => fn());
}

// timers get slowed down to once a second when the window is minimized, messages don't
function breathe() {
  return new Promise<void>((done) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      done();
    };
    c.port2.postMessage(0);
  });
}

// what the job came to, or null if someone cancelled it. one at a time
export async function paced<R>(title: string, steps: Generator<Step, R>): Promise<R | null> {
  if (running) return null;
  running = true;
  let stopped = false;
  const cancel = () => { stopped = true; };
  const began = performance.now();
  try {
    for (;;) {
      const until = performance.now() + BITE;
      let at: Step;
      do {
        const r = steps.next();
        if (r.done) return r.value;
        at = r.value;
      } while (performance.now() < until);
      if (performance.now() - began > QUICK) show({ title, cancel, ...at });
      await breathe();
      if (stopped) {
        steps.return(undefined as never);
        return null;
      }
    }
  } finally {
    running = false;
    show(null);
  }
}

export function allAtOnce<R>(steps: Generator<Step, R>): R {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}
