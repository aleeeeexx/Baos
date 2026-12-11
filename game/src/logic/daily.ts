/** 每日次数：本地占位。正式版应由云函数按 openid + 北京时间日期记账。 */

const FREE_SCANS = 5;
const AD_SCANS_CAP = 5;
const FREE_RETRY = 1;
const AD_RETRY_CAP = 3;

export interface DailyState {
  date: string;
  /** 已消耗的扫描总次数 */
  scansUsed: number;
  /** 已通过广告获得的额外次数 */
  adGranted: number;
  freeRetryUsed: number;
  adRetryUsed: number;
}

function shanghaiDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

const KEY = "baos_daily_v1";

export function loadDaily(): DailyState {
  const today = shanghaiDate();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DailyState;
      if (parsed.date === today) return parsed;
    }
  } catch {
    /* ignore */
  }
  const fresh: DailyState = {
    date: today,
    scansUsed: 0,
    adGranted: 0,
    freeRetryUsed: 0,
    adRetryUsed: 0,
  };
  saveDaily(fresh);
  return fresh;
}

export function saveDaily(s: DailyState) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

export function remainingScans(s: DailyState = loadDaily()): number {
  return Math.max(0, FREE_SCANS + s.adGranted - s.scansUsed);
}

export function consumeScan(): boolean {
  const s = loadDaily();
  if (remainingScans(s) <= 0) return false;
  s.scansUsed += 1;
  saveDaily(s);
  return true;
}

/** 占位：假装看完激励视频 +1 扫描 */
export function grantAdScan(): { ok: boolean; reason?: string } {
  const s = loadDaily();
  if (s.adGranted >= AD_SCANS_CAP) {
    return { ok: false, reason: "今日广告加次已达上限（占位，未接通微信广告）" };
  }
  s.adGranted += 1;
  saveDaily(s);
  return { ok: true };
}

export function canRetry(): { ok: boolean; kind: "free" | "ad" | "none"; reason?: string } {
  const s = loadDaily();
  if (s.freeRetryUsed < FREE_RETRY) return { ok: true, kind: "free" };
  if (s.adRetryUsed < AD_RETRY_CAP) return { ok: true, kind: "ad" };
  return { ok: false, kind: "none", reason: "今日再试次数已用完（占位）" };
}

export function consumeRetry(kind: "free" | "ad") {
  const s = loadDaily();
  if (kind === "free") s.freeRetryUsed += 1;
  else s.adRetryUsed += 1;
  saveDaily(s);
}

export const DAILY_LIMITS = { FREE_SCANS, AD_SCANS_CAP, FREE_RETRY, AD_RETRY_CAP };
