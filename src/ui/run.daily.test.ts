import { beforeEach, describe, expect, it } from 'vitest';
import { dailySetup, dailyShareText, dayNumber, formatDailyCountdown, liveStreak, msUntilNextDaily, recordDaily, type RunScore } from './run';

const score = (over: Partial<RunScore> = {}): RunScore => ({ won: true, quarters: 8, val: 10, rank: 1, ...over });

beforeEach(() => {
  const mem = new Map<string, string>();
  const store = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
    clear: () => mem.clear(),
    key: () => null,
    length: 0,
  };
  Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true });
});

describe('UTC daily board', () => {
  it('counts Daily #1 as 1 Dec 2026 and rolls over at 00:00 UTC', () => {
    expect(dayNumber(new Date('2026-12-01T00:00:00.000Z'))).toBe(1);
    expect(dayNumber(new Date('2026-12-01T23:59:59.999Z'))).toBe(1);
    expect(dayNumber(new Date('2026-12-02T00:00:00.000Z'))).toBe(2);
    expect(dayNumber(new Date('2026-12-15T18:30:00.000Z'))).toBe(15);
    expect(dailySetup(1).seed).toBe('unicornist-daily-1');
    expect(dailySetup(dayNumber(new Date('2026-12-15T18:30:00.000Z'))).seed).toBe('unicornist-daily-15');
  });

  it('uses the UTC date when the local calendar day is different', () => {
    // 07:30 UTC on 2 Dec is still 1 Dec in US Pacific, and already 2 Dec in India.
    const instant = new Date('2026-12-02T07:30:00.000Z');
    expect(dayNumber(instant)).toBe(2);
    expect(dailySetup(dayNumber(instant)).seed).toBe('unicornist-daily-2');
    const local = Date.UTC(instant.getFullYear(), instant.getMonth(), instant.getDate());
    const utc = Date.UTC(instant.getUTCFullYear(), instant.getUTCMonth(), instant.getUTCDate());
    if (local !== utc) {
      const legacy = Math.max(1, Math.round((local - Date.UTC(2026, 11, 1)) / 86400000) + 1);
      expect(legacy).not.toBe(dayNumber(instant));
    }
  });

  it('counts down to the next UTC midnight as a duration', () => {
    const now = new Date('2026-12-01T22:30:00.000Z');
    expect(msUntilNextDaily(now)).toBe(90 * 60 * 1000);
    expect(formatDailyCountdown(msUntilNextDaily(now))).toBe('1h 30m');
    expect(formatDailyCountdown(12 * 60 * 60 * 1000 + 19 * 60 * 1000)).toBe('12h 19m');
    expect(formatDailyCountdown(30_000)).toBe('1m');
    expect(formatDailyCountdown(0)).toBe('0m');
  });

  it('treats consecutive UTC day numbers as a streak and ignores a same-day replay', () => {
    expect(recordDaily(5, score(), ['Jeff Bezos']).streak).toBe(1);
    expect(recordDaily(5, score({ quarters: 4 }), []).results[5].quarters).toBe(8);
    expect(recordDaily(6, score(), []).streak).toBe(2);
    expect(liveStreak(new Date('2026-12-06T12:00:00.000Z'))).toBe(2);
    expect(liveStreak(new Date('2026-12-07T00:30:00.000Z'))).toBe(2);
    expect(liveStreak(new Date('2026-12-08T00:00:00.000Z'))).toBe(0);
    expect(recordDaily(8, score({ won: false, val: 4, rank: 2 }), []).streak).toBe(1);
  });

  it('puts the UTC day number in the share text', () => {
    const text = dailyShareText(15, score(), ['Falguni Nayar'], 2, 'Rocketly');
    expect(text.startsWith('Unicornist Daily Board #15')).toBe(true);
    expect(text).toContain('IPO');
    expect(text).toContain('Beat Falguni Nayar');
  });
});
