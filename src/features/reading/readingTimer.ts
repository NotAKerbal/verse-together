export const AUTO_READ_DELAY_MS = 20_000;
export const RETRY_DELAY_MS = 60_000;
export const RETRY_LIMIT = 10;
export const SUSPENDED_AFTER_MS = 60_000;
export const CHECK_IN_MS = 5_000;

export type ReadingTimerStore = {
  logged: Set<string>;
  readTime: Map<string, number>;
  retryAfter: Map<string, number>;
  failures: Map<string, number>;
  qualifiedAt: Map<string, number>;
  sessions: Map<string, number>;
};

export type ReadingTimerClock = {
  now(): number;
  today(): string;
  startOfToday(): number;
  msUntilNextDay(): number;
  visible(): boolean;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

function sessionOf(id: string): string {
  return id.slice(0, id.indexOf("|") + 1);
}

export function forgetReadingTimes(store: ReadingTimerStore, prefix: string) {
  store.sessions.set(prefix, (store.sessions.get(prefix) ?? 0) + 1);
  for (const id of [...store.logged]) if (id.startsWith(prefix)) store.logged.delete(id);
  for (const map of [store.readTime, store.retryAfter, store.failures, store.qualifiedAt]) {
    for (const id of [...map.keys()]) if (id.startsWith(prefix)) map.delete(id);
  }
}

export function createReadingTimerStore(): ReadingTimerStore {
  return { logged: new Set(), readTime: new Map(), retryAfter: new Map(), failures: new Map(), qualifiedAt: new Map(), sessions: new Map() };
}

function startOfDayAfter(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date + 1).getTime();
}

function localDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function systemClock(visible: () => boolean): ReadingTimerClock {
  return {
    now: () => Date.now(),
    today: () => localDay(new Date()),
    startOfToday: () => {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    },
    msUntilNextDay: () => {
      const now = new Date();
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 1000;
    },
    visible,
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
}

function save(
  store: ReadingTimerStore,
  clock: ReadingTimerClock,
  id: string,
  qualifiedAt: number,
  write: (at: number) => Promise<void>,
  generation: number
) {
  const session = sessionOf(id);
  const sameSession = () => (store.sessions.get(session) ?? 0) === generation;
  if (!sameSession()) return;
  if (store.logged.has(id) || (store.retryAfter.get(id) ?? 0) > clock.now()) return;
  if ((store.failures.get(id) ?? 0) >= RETRY_LIMIT) return;
  if (!store.qualifiedAt.has(id)) store.qualifiedAt.set(id, qualifiedAt);
  const at = store.qualifiedAt.get(id)!;
  store.logged.add(id);
  write(at).then(
    () => {
      if (!sameSession()) return;
      store.failures.delete(id);
      store.retryAfter.delete(id);
    },
    () => {
      if (!sameSession()) return;
      store.logged.delete(id);
      const failures = (store.failures.get(id) ?? 0) + 1;
      store.failures.set(id, failures);
      store.retryAfter.set(id, clock.now() + RETRY_DELAY_MS);
      if (failures >= RETRY_LIMIT) return;
      clock.setTimeout(() => {
        save(store, clock, id, at, write, generation);
      }, RETRY_DELAY_MS);
    }
  );
}

export function startReadingTimer({
  key,
  clock,
  store,
  record,
}: {
  key: (day: string) => string;
  clock: ReadingTimerClock;
  store: ReadingTimerStore;
  record: (day: string, at: number) => Promise<void>;
}) {
  let day = clock.today();
  let startedAt: number | null = clock.visible() ? clock.now() : null;
  let timer: unknown = null;
  let expectedAt: number | null = null;
  let lastSeen = clock.now();
  const session = sessionOf(key(day));
  const generation = store.sessions.get(session) ?? 0;
  const sameSession = () => (store.sessions.get(session) ?? 0) === generation;

  const add = (logDay: string, ms: number) => {
    if (sameSession()) store.readTime.set(key(logDay), (store.readTime.get(key(logDay)) ?? 0) + ms);
  };
  const pause = () => {
    if (startedAt === null) return;
    add(day, clock.now() - startedAt);
    startedAt = null;
  };
  const log = (logDay: string, at: number) => save(store, clock, key(logDay), at, (qualifiedAt) => record(logDay, qualifiedAt), generation);
  const rollover = () => {
    const today = clock.today();
    if (today === day) return;
    const dayEnd = startOfDayAfter(day);
    if (startedAt !== null) {
      add(day, Math.max(0, Math.min(clock.now(), dayEnd) - startedAt));
      startedAt = Math.max(startedAt, clock.startOfToday());
    }
    if ((store.readTime.get(key(day)) ?? 0) >= AUTO_READ_DELAY_MS) log(day, Math.min(clock.now(), dayEnd - 1));
    day = today;
  };
  const resumeAfterGap = () => {
    if (expectedAt === null || startedAt === null || clock.now() - expectedAt <= SUSPENDED_AFTER_MS) return;
    const dayEnd = startOfDayAfter(day);
    add(day, Math.max(0, Math.min(lastSeen, dayEnd) - startedAt));
    startedAt = null;
    if ((store.readTime.get(key(day)) ?? 0) >= AUTO_READ_DELAY_MS) log(day, Math.min(lastSeen, dayEnd - 1));
    rollover();
    startedAt = clock.visible() ? clock.now() : null;
  };
  const elapsed = () => (store.readTime.get(key(day)) ?? 0) + (startedAt === null ? 0 : clock.now() - startedAt);
  const settle = () => {
    rollover();
    if (elapsed() >= AUTO_READ_DELAY_MS) log(day, clock.now());
  };
  const schedule = () => {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null;
    expectedAt = null;
    lastSeen = clock.now();
    if (!sameSession()) return;
    rollover();
    if (startedAt === null) return;
    const id = key(day);
    const wait =
      store.logged.has(id) || store.failures.has(id)
        ? clock.msUntilNextDay()
        : Math.max(AUTO_READ_DELAY_MS - elapsed(), 0);
    const delay = Math.min(wait, clock.msUntilNextDay(), CHECK_IN_MS);
    expectedAt = clock.now() + delay;
    timer = clock.setTimeout(() => {
      resumeAfterGap();
      settle();
      schedule();
    }, delay);
  };

  schedule();
  return {
    visibilityChanged() {
      resumeAfterGap();
      if (clock.visible()) {
        rollover();
        if (startedAt === null) startedAt = clock.now();
      } else {
        settle();
        pause();
      }
      schedule();
    },
    stop() {
      resumeAfterGap();
      settle();
      if (timer !== null) clock.clearTimeout(timer);
      pause();
    },
  };
}
