/** Split common catalogue strengths without discarding unfamiliar formulations. */
export function splitMedicineStrength(value?: string | null): { strength: string; strengthUnit: string } {
  const raw = value?.trim() ?? '';
  if (!raw) return { strength: '', strengthUnit: '' };
  const match = raw.match(/^(\d+(?:\.\d+)?)\s*(mcg|mg|ml|g|%|iu|units?)$/i);
  return match ? { strength: match[1], strengthUnit: match[2] } : { strength: raw, strengthUnit: '' };
}
