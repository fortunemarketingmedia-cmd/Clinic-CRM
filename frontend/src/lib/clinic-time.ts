export const CLINIC_TIME_ZONE = 'Asia/Kolkata';

const CLINIC_UTC_OFFSET = '+05:30';
const CLINIC_OFFSET_MS = 330 * 60_000;
const timeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: CLINIC_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
});

/** Convert a datetime-local field in India Standard Time to an instant. */
export function clinicDateTime(value: string) {
  return new Date(`${value}${CLINIC_UTC_OFFSET}`);
}

/** Show a stored instant as the clinic's wall-clock time in a datetime-local field. */
export function clinicDateTimeInput(value: Date | string) {
  const date = new Date(value);
  // India Standard Time has no daylight saving. Shift before reading UTC fields.
  return new Date(date.getTime() + CLINIC_OFFSET_MS).toISOString().slice(0, 16);
}

export function clinicDateKey(value: Date | string = new Date()) {
  return clinicDateTimeInput(value).slice(0, 10);
}

/** Read a date stored at UTC midnight for calendar navigation. */
export function calendarDateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function clinicHour(value: Date | string) {
  return Number(clinicDateTimeInput(value).slice(11, 13));
}

export function formatClinicTime(value: Date | string) {
  return timeFormatter.format(new Date(value));
}

export function formatClinicDateTime(value: Date | string) {
  return new Date(value).toLocaleString('en-IN', {
    timeZone: CLINIC_TIME_ZONE,
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function clinicDateRange(firstDay: string, lastDay = firstDay) {
  return {
    start: clinicDateTime(`${firstDay}T00:00:00`),
    end: clinicDateTime(`${lastDay}T23:59:59.999`),
  };
}
