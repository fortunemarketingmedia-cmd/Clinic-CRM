import type { ClinicService } from '@prisma/client';

type SavedTreatment = { id: string; value: string };

const nameKey = (name: string) => name.trim().toLowerCase();

/**
 * Clinic services plus the treatments doctors saved while prescribing. An active service wins over a saved name because it
 * carries the price and duration; a saved name replaces an inactive service, since a doctor is offering it again.
 */
export function mergeTreatmentCatalogue(services: ClinicService[], saved: SavedTreatment[]) {
  const activeServices = new Set(services.filter((service) => service.active).map((service) => nameKey(service.name)));
  const added = new Map<string, SavedTreatment>();
  for (const entry of saved) {
    const key = nameKey(entry.value);
    if (!activeServices.has(key) && !added.has(key)) added.set(key, entry);
  }
  return [
    ...services.filter((service) => !added.has(nameKey(service.name))).map((service) => ({ ...service, source: 'SERVICE' as const })),
    ...[...added.values()].map((entry) => ({
      id: `prescription:${entry.id}`, branchId: null, name: entry.value, category: null, durationMinutes: null, basePrice: null,
      resourceType: 'TREATMENT_ROOM' as const, active: true, source: 'PRESCRIPTION' as const,
    })),
  ].sort((a, b) => a.name.localeCompare(b.name));
}
