import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  AUTO_READ_DELAY_MS,
  RETRY_DELAY_MS,
  RETRY_LIMIT,
  createReadingTimerStore,
  forgetReadingTimes,
  startReadingTimer,
  systemClock,
} from "../src/features/reading/readingTimer";

let visible = true;
const key = (day: string) => `reader|${day}|1nephi|3`;

function start(store = createReadingTimerStore(), record: (day: string, at: number) => Promise<void> = vi.fn(async (day: string, at: number) => void [day, at])) {
  const timer = startReadingTimer({ key, clock: systemClock(() => visible), store, record });
  return { timer, record: vi.mocked(record), store };
}

beforeEach(() => {
  visible = true;
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 4, 10, 0, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("automatic chapter reading", () => {
  test("logs once after 20 seconds of visible reading, and not again that day", async () => {
    const { record } = start();
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS - 1);
    expect(record).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(record).toHaveBeenCalledExactlyOnceWith("2026-12-04", expect.any(Number));
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(record).toHaveBeenCalledTimes(1);
  });

  test("hidden time doesn't count", async () => {
    const { timer, record } = start();
    await vi.advanceTimersByTimeAsync(10_000);
    visible = false;
    timer.visibilityChanged();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(record).not.toHaveBeenCalled();
    visible = true;
    timer.visibilityChanged();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(record).toHaveBeenCalledOnce();
  });

  test("reading time adds up across a restart of the timer", async () => {
    const store = createReadingTimerStore();
    const first = start(store);
    await vi.advanceTimersByTimeAsync(15_000);
    first.timer.stop();
    const second = start(store);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(second.record).toHaveBeenCalledExactlyOnceWith("2026-12-04", expect.any(Number));
  });

  test("a timer that fires late after midnight still credits the earlier day, and the new day starts from midnight", async () => {
    vi.setSystemTime(new Date(2026, 11, 4, 23, 59, 30));
    const { record } = start();
    vi.setSystemTime(new Date(2026, 11, 5, 0, 0, 30));
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersToNextTimerAsync();
    expect(record).toHaveBeenCalledWith("2026-12-04", new Date(2026, 11, 5).getTime() - 1);
    expect(record).toHaveBeenCalledWith("2026-12-05", expect.any(Number));
  });

  test("a tab asleep across two midnights credits no day with the time it slept", async () => {
    vi.setSystemTime(new Date(2026, 11, 4, 23, 59, 30));
    const { record } = start();
    vi.setSystemTime(new Date(2026, 11, 6, 9, 0, 0));
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersToNextTimerAsync();
    expect(record.mock.calls.some(([day]) => day === "2026-12-04" || day === "2026-12-05")).toBe(false);
  });

  test("a tab suspended past midnight doesn't count the time it slept, on either day", async () => {
    vi.setSystemTime(new Date(2026, 11, 4, 23, 59, 55));
    const { record, timer } = start();
    vi.setSystemTime(new Date(2026, 11, 6, 9, 0, 0));
    await vi.advanceTimersToNextTimerAsync();
    expect(record).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    expect(record).toHaveBeenCalledExactlyOnceWith("2026-12-06", expect.any(Number));
    timer.stop();
  });

  test("a chapter opened just before the computer slept isn't logged on waking", async () => {
    vi.setSystemTime(new Date(2026, 11, 4, 22, 0, 0));
    const { record } = start();
    await vi.advanceTimersByTimeAsync(1_000);
    vi.setSystemTime(new Date(2026, 11, 5, 0, 0, 0).getTime() + 2 * 60 * 60 * 1000);
    await vi.advanceTimersToNextTimerAsync();
    expect(record).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    expect(record).toHaveBeenCalledExactlyOnceWith("2026-12-05", expect.any(Number));
  });

  test("time read before sleeping still counts toward its day", async () => {
    vi.setSystemTime(new Date(2026, 11, 4, 22, 0, 0));
    const { record } = start();
    await vi.advanceTimersByTimeAsync(15_000);
    vi.setSystemTime(new Date(2026, 11, 4, 23, 0, 0));
    await vi.advanceTimersToNextTimerAsync();
    expect(record).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(record).toHaveBeenCalledExactlyOnceWith("2026-12-04", expect.any(Number));
  });

  test("staying on the chapter past midnight logs the new day after a fresh 20 seconds", async () => {
    vi.setSystemTime(new Date(2026, 11, 4, 23, 59, 0));
    const { record } = start();
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    expect(record).toHaveBeenCalledExactlyOnceWith("2026-12-04", expect.any(Number));
    await vi.advanceTimersByTimeAsync(40_000 + 1000 + AUTO_READ_DELAY_MS);
    expect(record).toHaveBeenLastCalledWith("2026-12-05", expect.any(Number));
    expect(record).toHaveBeenCalledTimes(2);
  });

  test("a failed write waits a minute before trying again, without a tight loop", async () => {
    const record = vi.fn(async () => {
      throw new Error("Storage is full");
    });
    start(createReadingTimerStore(), record);
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    expect(record).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS - 1);
    expect(record).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(record).toHaveBeenCalledTimes(2);
  });

  test("leaving the chapter just after midnight still logs a qualifying reading for the earlier day", async () => {
    vi.setSystemTime(new Date(2026, 11, 4, 23, 59, 30));
    const { timer, record } = start();
    vi.setSystemTime(new Date(2026, 11, 5, 0, 0, 5));
    timer.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(record).toHaveBeenCalledExactlyOnceWith("2026-12-04", expect.any(Number));
  });

  test("hiding the page after qualifying logs the reading before pausing", async () => {
    const { timer, record } = start();
    vi.setSystemTime(Date.now() + AUTO_READ_DELAY_MS + 5_000);
    visible = false;
    timer.visibilityChanged();
    await vi.advanceTimersByTimeAsync(0);
    expect(record).toHaveBeenCalledExactlyOnceWith("2026-12-04", expect.any(Number));
  });

  test("a write that fails just before midnight is retried for its own day after the new day begins", async () => {
    vi.setSystemTime(new Date(2026, 11, 4, 23, 59, 35));
    let fail = true;
    const record = vi.fn(async (day: string) => {
      if (fail && day === "2026-12-04") throw new Error("offline");
    });
    start(createReadingTimerStore(), record);
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    expect(record).toHaveBeenCalledWith("2026-12-04", expect.any(Number));
    fail = false;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS + AUTO_READ_DELAY_MS);
    expect(record.mock.calls.filter(([day]) => day === "2026-12-04")).toHaveLength(2);
    expect(record).toHaveBeenCalledWith("2026-12-05", expect.any(Number));
  });

  test("a retry still in flight doesn't spin the timer", async () => {
    let settle: () => void = () => {};
    const record = vi.fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockImplementationOnce(() => new Promise<void>((resolve) => { settle = resolve; }));
    start(createReadingTimerStore(), record);
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS + RETRY_DELAY_MS);
    expect(record).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(record).toHaveBeenCalledTimes(2);
    settle();
  });


  test("a failed write is retried for its own day even after the reader closes and midnight passes", async () => {
    vi.setSystemTime(new Date(2026, 11, 4, 23, 59, 0));
    let fail = true;
    const record = vi.fn(async (day: string) => {
      if (fail) throw new Error(`offline ${day}`);
    });
    const { timer } = start(createReadingTimerStore(), record);
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    timer.stop();
    fail = false;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    expect(record.mock.calls.map(([day]) => day)).toEqual(["2026-12-04", "2026-12-04"]);
    const [first, retry] = record.mock.calls.map((call) => (call as unknown[])[1] as number);
    expect(retry).toBe(first);
    expect(first).toBeLessThan(new Date(2026, 11, 5).getTime());
  });

  test("a guest's failed write isn't retried once an account signs in, so a later account can't claim it", async () => {
    const store = createReadingTimerStore();
    const guestKey = (day: string) => `device|${day}|1nephi|3`;
    let fail = true;
    const record = vi.fn(async (day: string) => {
      if (fail) throw new Error(`storage full ${day}`);
    });
    const timer = startReadingTimer({ key: guestKey, clock: systemClock(() => visible), store, record });
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    timer.stop();
    forgetReadingTimes(store, "device|");
    fail = false;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS * 3);
    expect(record).toHaveBeenCalledTimes(1);
  });

  test("a guest's failed write before midnight is still retried for that day after the reader reopens", async () => {
    vi.setSystemTime(new Date(2026, 11, 4, 23, 59, 25));
    const store = createReadingTimerStore();
    const guestKey = (day: string) => `device|${day}|1nephi|3`;
    let fail = true;
    const record = vi.fn(async (day: string) => {
      if (fail) throw new Error(`storage full ${day}`);
    });
    const first = startReadingTimer({ key: guestKey, clock: systemClock(() => visible), store, record });
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    first.stop();
    const again = startReadingTimer({ key: guestKey, clock: systemClock(() => visible), store, record });
    fail = false;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS + AUTO_READ_DELAY_MS);
    again.stop();
    const days = record.mock.calls.map(([day]) => day);
    expect(days.filter((day) => day === "2026-12-04").length).toBeGreaterThanOrEqual(2);
    expect(days).toContain("2026-12-05");
  });

  test("forgetting a session's reading time starts the next session from zero, leaving other readers alone", async () => {
    const store = createReadingTimerStore();
    const record = vi.fn(async () => {});
    const guestKey = (day: string) => `device|${day}|1nephi|3`;
    const guest = startReadingTimer({ key: guestKey, clock: systemClock(() => visible), store, record });
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS - 1000);
    guest.stop();
    store.readTime.set("alice|2026-12-04|1nephi|3", 5000);
    forgetReadingTimes(store, "device|");
    expect([...store.readTime.keys()]).toEqual(["alice|2026-12-04|1nephi|3"]);
    const next = startReadingTimer({ key: guestKey, clock: systemClock(() => visible), store, record });
    await vi.advanceTimersByTimeAsync(1000);
    expect(record).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    next.stop();
    expect(record).toHaveBeenCalledTimes(1);
  });

  test("a retry queued in an earlier guest session leaves the next session's retry and reading time alone", async () => {
    const store = createReadingTimerStore();
    const guestKey = (day: string) => `device|${day}|1nephi|3`;
    const times: number[] = [];
    let fail = true;
    const record = vi.fn(async (_day: string, at: number) => {
      times.push(at);
      if (fail) throw new Error("storage full");
    });
    const first = startReadingTimer({ key: guestKey, clock: systemClock(() => visible), store, record });
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    first.stop();
    forgetReadingTimes(store, "device|");
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS / 2);
    const second = startReadingTimer({ key: guestKey, clock: systemClock(() => visible), store, record });
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    const qualified = times.at(-1)!;
    const calls = record.mock.calls.length;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS / 2);
    expect(record.mock.calls.length).toBe(calls);
    fail = false;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS / 2 + 1000);
    second.stop();
    expect(times.at(-1)).toBe(qualified);
  });

  test("a guest reader reopened in the same session keeps the time its reading first qualified", async () => {
    const store = createReadingTimerStore();
    const guestKey = (day: string) => `device|${day}|1nephi|3`;
    const times: number[] = [];
    let fail = true;
    const record = vi.fn(async (_day: string, at: number) => {
      times.push(at);
      if (fail) throw new Error("storage full");
    });
    const first = startReadingTimer({ key: guestKey, clock: systemClock(() => visible), store, record });
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    first.stop();
    const again = startReadingTimer({ key: guestKey, clock: systemClock(() => visible), store, record });
    fail = false;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS + AUTO_READ_DELAY_MS);
    again.stop();
    expect(times.length).toBeGreaterThan(1);
    expect(new Set(times).size).toBe(1);
  });

  test("a guest timer still running when a session appears adds no time and saves nothing afterwards", async () => {
    const store = createReadingTimerStore();
    const guestKey = (day: string) => `device|${day}|1nephi|3`;
    const record = vi.fn(async () => {});
    const stale = startReadingTimer({ key: guestKey, clock: systemClock(() => visible), store, record });
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS - 1000);
    forgetReadingTimes(store, "device|");
    await vi.advanceTimersByTimeAsync(5000);
    expect(vi.getTimerCount()).toBe(0);
    stale.stop();
    expect(record).not.toHaveBeenCalled();
    expect(store.readTime.size).toBe(0);
    const next = startReadingTimer({ key: guestKey, clock: systemClock(() => visible), store, record });
    await vi.advanceTimersByTimeAsync(1000);
    expect(record).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    next.stop();
    expect(record).toHaveBeenCalledTimes(1);
  });

  test("a write that fails after the reader moved to another chapter is still retried", async () => {
    const store = createReadingTimerStore();
    let reject: (error: Error) => void = () => {};
    const first = vi.fn()
      .mockImplementationOnce(() => new Promise<void>((_, fail) => { reject = fail; }))
      .mockResolvedValue(undefined);
    const john1 = startReadingTimer({ key: (day) => `reader|${day}|john|1`, clock: systemClock(() => visible), store, record: first });
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS);
    john1.stop();
    startReadingTimer({ key: (day) => `reader|${day}|john|2`, clock: systemClock(() => visible), store, record: vi.fn(async () => {}) });
    reject(new Error("offline"));
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    expect(first).toHaveBeenCalledTimes(2);
  });

  test("retries stop after a bounded number of failures", async () => {
    const record = vi.fn(async () => {
      throw new Error("refused");
    });
    start(createReadingTimerStore(), record);
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS + RETRY_DELAY_MS * (RETRY_LIMIT + 3));
    expect(record).toHaveBeenCalledTimes(RETRY_LIMIT);
  });

  test("leaving the reader after the retry cap doesn't try again", async () => {
    const record = vi.fn(async () => {
      throw new Error("refused");
    });
    const { timer } = start(createReadingTimerStore(), record);
    await vi.advanceTimersByTimeAsync(AUTO_READ_DELAY_MS + RETRY_DELAY_MS * (RETRY_LIMIT + 1));
    timer.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(record).toHaveBeenCalledTimes(RETRY_LIMIT);
  });
});
