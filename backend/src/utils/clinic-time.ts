import { z } from 'zod';

// The clinic runs on Indian Standard Time, which has no daylight saving, so a fixed offset is exact.
export const CLINIC_TIME_ZONE = 'Asia/Kolkata';
const CLINIC_UTC_OFFSET = '+05:30';

// "2026-12-03T10:00" or "2026-12-03T10:00:00(.000)" with no "Z" and no "+hh:mm": a wall-clock time from a datetime-local input.
const naiveDateTime = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/;

/**
 * Reads a date-time sent without a timezone as clinic (IST) wall-clock time.
 *
 * Without this, `new Date("2026-12-03T10:00")` uses the *server's* timezone: on a UTC host a 10:00 AM booking was
 * saved as 10:00 UTC and shown back as 3:30 PM. Values that already carry a timezone, date-only values and
 * Date objects pass through unchanged.
 */
export function toClinicDate(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!naiveDateTime.test(trimmed)) return value;
  return new Date(`${trimmed.replace(' ', 'T')}${CLINIC_UTC_OFFSET}`);
}

/** Drop-in replacement for `z.coerce.date()` that treats timezone-less date-times as clinic time. */
export function clinicDate() {
  return z.preprocess(toClinicDate, z.coerce.date());
}

/** 11:00 AM clinic time on the clinic day of `value`. A day chosen without a time must not fall due at 5:30 AM IST. */
export function clinicWorkingTime(value: Date) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: CLINIC_TIME_ZONE }).format(value);
  return new Date(`${day}T11:00:00${CLINIC_UTC_OFFSET}`);
}
