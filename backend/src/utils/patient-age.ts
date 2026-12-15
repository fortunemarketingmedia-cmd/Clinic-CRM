import { CLINIC_TIME_ZONE } from './clinic-time.js';

export type AgeRecord = { age: number | null; dateOfBirth: Date | null; ageRecordedAt: Date | null };
type AgeInput = { age?: number | null; dateOfBirth?: Date | null };
const clinicDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: CLINIC_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});

function completedYears(start: Date, end: string) {
  const first = start.toISOString().slice(0, 10);
  const years = Number(end.slice(0, 4)) - Number(first.slice(0, 4));
  return years - Number(end.slice(5) < first.slice(5));
}

export function patientAge(patient: AgeRecord, asOf = new Date()): number | null {
  const day = clinicDay.format(asOf);
  if (patient.age != null && patient.ageRecordedAt) {
    return patient.age + Math.max(0, completedYears(patient.ageRecordedAt, day));
  }
  if (patient.dateOfBirth) {
    const age = completedYears(patient.dateOfBirth, day);
    if (age >= 0) return age;
  }
  return patient.age;
}

export function patientAgeChange(input: AgeInput, existing?: AgeRecord, now = new Date()): { age?: number | null; ageRecordedAt?: Date | null } {
  if (input.age === undefined) return input.dateOfBirth ? { ageRecordedAt: null } : {};
  if (input.age === null) return { age: null, ageRecordedAt: null };

  const day = clinicDay.format(now);
  const birthDate = input.dateOfBirth === undefined ? existing?.dateOfBirth : input.dateOfBirth;
  if (birthDate && completedYears(birthDate, day) === input.age) {
    return { age: input.age, ageRecordedAt: null };
  }
  if (existing?.ageRecordedAt && input.dateOfBirth === undefined && patientAge(existing, now) === input.age) {
    return { age: undefined };
  }
  return { age: input.age, ageRecordedAt: new Date(day) };
}
