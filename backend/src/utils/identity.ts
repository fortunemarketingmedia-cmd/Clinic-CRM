export function normalizeMobile(value: string) {
  const digits = value.replace(/\D/g, '');

  // Clinic contact numbers are Indian mobile numbers. Keeping the final ten
  // digits makes local, +91 and 0-prefixed representations resolve identically.
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function normalizeEmail(value?: string | null) {
  const normalized = value?.trim().toLowerCase();
  return normalized || undefined;
}

/** Family members often share one mobile or email, so a contact alone never identifies a person. */
export function normalizePersonName(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

export function isSameName(left: string, right: string) {
  return normalizePersonName(left) === normalizePersonName(right);
}

type PersonCandidate = { fullName: string; patient?: { fullName: string; deletedAt?: Date | null } | null };

/**
 * Pick the person a name belongs to among people sharing a contact. A registered patient's own name wins over
 * the name on the enquiry. A lone first name ("Rahul") matches "Rahul Sharma" only when nobody else could be meant.
 */
export function matchPersonByName<T extends PersonCandidate>(candidates: T[], fullName: string): T | null {
  const known = candidates.map((person) => ({
    person,
    name: normalizePersonName(person.patient && !person.patient.deletedAt ? person.patient.fullName : person.fullName),
  }));
  const wanted = normalizePersonName(fullName);
  const exact = known.filter((item) => item.name === wanted);
  if (exact.length) return (exact.find((item) => item.person.patient && !item.person.patient.deletedAt) ?? exact[0]).person;
  const shortForm = known.filter(({ name }) => (!wanted.includes(' ') && name.startsWith(`${wanted} `)) || (!name.includes(' ') && wanted.startsWith(`${name} `)));
  return wanted && shortForm.length === 1 && shortForm[0].name ? shortForm[0].person : null;
}
