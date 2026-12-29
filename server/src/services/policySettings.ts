import NodeCache from "node-cache";
import { db } from "../db";

export type PolicySettings = {
  coCurricularAdvanceDays: number;
  openAllAdvanceDays: number;
  closedClubAdvanceDays: number;
  meetAdvanceDays: number;
  restrictedStartTime: string; // HH:mm
  restrictedEndTime: string; // HH:mm
  restrictedStartMinutes: number;
  restrictedEndMinutes: number;
  weekendStartTime: string; // HH:mm
  weekendEndTime: string; // HH:mm
  weekendStartMinutes: number;
  weekendEndMinutes: number;
  coCurricularLimit: number;
  reportDeadlineDays: number;
  reportReminderDays: number[];
};

const policyCache = new NodeCache({ stdTTL: 60, checkperiod: 60 });
const CACHE_KEY = "policy_settings";

export const DEFAULT_POLICY_RAW = {
  policy_co_curricular_advance_days: "14",
  policy_open_all_advance_days: "20",
  policy_closed_club_advance_days: "1",
  policy_meet_advance_days: "0",
  policy_restricted_start_time: "08:00",
  policy_restricted_end_time: "19:00",
  policy_weekend_start_time: "00:00",
  policy_weekend_end_time: "08:00",
  policy_co_curricular_limit: "4",
  policy_report_deadline_days: "7",
  policy_report_reminder_days: "3,7,10",
} as const;

export function parseTimeToMinutes(
  hhmm: string,
  fallbackMinutes: number,
): number {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return fallbackMinutes;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatMinutes12h(minutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, minutes));
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

function parseNonNegativeInt(
  val: string | undefined,
  fallback: number,
): number {
  if (val === undefined) return fallback;
  const parsed = Number.parseInt(val, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseReminderDays(val: string | undefined): number[] {
  if (!val) return [3, 7, 10];
  const days = val
    .split(",")
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
  return days.length > 0
    ? [...new Set(days)].sort((a, b) => a - b)
    : [3, 7, 10];
}

const DEFAULT_POLICY_SETTINGS: PolicySettings = {
  coCurricularAdvanceDays: Number(DEFAULT_POLICY_RAW.policy_co_curricular_advance_days),
  openAllAdvanceDays: Number(DEFAULT_POLICY_RAW.policy_open_all_advance_days),
  closedClubAdvanceDays: Number(DEFAULT_POLICY_RAW.policy_closed_club_advance_days),
  meetAdvanceDays: Number(DEFAULT_POLICY_RAW.policy_meet_advance_days),
  restrictedStartTime: DEFAULT_POLICY_RAW.policy_restricted_start_time,
  restrictedEndTime: DEFAULT_POLICY_RAW.policy_restricted_end_time,
  restrictedStartMinutes: parseTimeToMinutes(DEFAULT_POLICY_RAW.policy_restricted_start_time, 8 * 60),
  restrictedEndMinutes: parseTimeToMinutes(DEFAULT_POLICY_RAW.policy_restricted_end_time, 19 * 60),
  weekendStartTime: DEFAULT_POLICY_RAW.policy_weekend_start_time,
  weekendEndTime: DEFAULT_POLICY_RAW.policy_weekend_end_time,
  weekendStartMinutes: parseTimeToMinutes(DEFAULT_POLICY_RAW.policy_weekend_start_time, 0),
  weekendEndMinutes: parseTimeToMinutes(DEFAULT_POLICY_RAW.policy_weekend_end_time, 8 * 60),
  coCurricularLimit: Number(DEFAULT_POLICY_RAW.policy_co_curricular_limit),
  reportDeadlineDays: Number(DEFAULT_POLICY_RAW.policy_report_deadline_days),
  reportReminderDays: [3, 7, 10],
};

export function invalidatePolicySettings() {
  policyCache.del(CACHE_KEY);
}

export async function getPolicySettings(): Promise<PolicySettings> {
  const cached = policyCache.get<PolicySettings>(CACHE_KEY);
  if (cached) return cached;

  try {
    const keys = Object.keys(DEFAULT_POLICY_RAW);
    const { rows } = await db.query(
      "SELECT key, value FROM public.settings WHERE key = ANY($1::text[])",
      [keys],
    );
    const map: Record<string, string> = {};
    for (const row of rows) {
      map[row.key] = row.value;
    }

    const restrictedStartTime =
      map.policy_restricted_start_time ||
      DEFAULT_POLICY_RAW.policy_restricted_start_time;
    const restrictedEndTime =
      map.policy_restricted_end_time ||
      DEFAULT_POLICY_RAW.policy_restricted_end_time;
    const weekendStartTime =
      map.policy_weekend_start_time ||
      DEFAULT_POLICY_RAW.policy_weekend_start_time;
    const weekendEndTime =
      map.policy_weekend_end_time || DEFAULT_POLICY_RAW.policy_weekend_end_time;

    const parsedWeekdayStart = parseTimeToMinutes(restrictedStartTime, 8 * 60);
    const parsedWeekdayEnd = parseTimeToMinutes(restrictedEndTime, 19 * 60);
    const validWeekdayRange = parsedWeekdayStart <= parsedWeekdayEnd;

    const parsedWeekendStart = parseTimeToMinutes(weekendStartTime, 0);
    const parsedWeekendEnd = parseTimeToMinutes(weekendEndTime, 8 * 60);
    const validWeekendRange = parsedWeekendStart <= parsedWeekendEnd;

    const settings: PolicySettings = {
      coCurricularAdvanceDays: parseNonNegativeInt(
        map.policy_co_curricular_advance_days,
        14,
      ),
      openAllAdvanceDays: parseNonNegativeInt(
        map.policy_open_all_advance_days,
        20,
      ),
      closedClubAdvanceDays: parseNonNegativeInt(
        map.policy_closed_club_advance_days,
        1,
      ),
      meetAdvanceDays: parseNonNegativeInt(map.policy_meet_advance_days, 0),
      restrictedStartTime: validWeekdayRange
        ? restrictedStartTime
        : DEFAULT_POLICY_RAW.policy_restricted_start_time,
      restrictedEndTime: validWeekdayRange
        ? restrictedEndTime
        : DEFAULT_POLICY_RAW.policy_restricted_end_time,
      restrictedStartMinutes: validWeekdayRange ? parsedWeekdayStart : 8 * 60,
      restrictedEndMinutes: validWeekdayRange ? parsedWeekdayEnd : 19 * 60,
      weekendStartTime: validWeekendRange
        ? weekendStartTime
        : DEFAULT_POLICY_RAW.policy_weekend_start_time,
      weekendEndTime: validWeekendRange
        ? weekendEndTime
        : DEFAULT_POLICY_RAW.policy_weekend_end_time,
      weekendStartMinutes: validWeekendRange ? parsedWeekendStart : 0,
      weekendEndMinutes: validWeekendRange ? parsedWeekendEnd : 8 * 60,
      coCurricularLimit: Math.max(
        1,
        parseNonNegativeInt(map.policy_co_curricular_limit, 4),
      ),
      reportDeadlineDays: Math.max(
        1,
        parseNonNegativeInt(map.policy_report_deadline_days, 7),
      ),
      reportReminderDays: parseReminderDays(map.policy_report_reminder_days),
    };

    policyCache.set(CACHE_KEY, settings);
    return settings;
  } catch (err) {
    console.error("Failed to load policy settings, using defaults:", err);
    return { ...DEFAULT_POLICY_SETTINGS };
  }
}
