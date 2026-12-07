import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import type { qrRegistrationSchema } from '../validations/qr.validation.js';
import { createPatientSchema, medicalProfileSchema } from '../validations/patient.validation.js';
import { isRegistrationFieldVisible, type SnapshotField } from './form-policy.js';

export type RegistrationInput = z.infer<typeof qrRegistrationSchema>;

export function registrationProfile(input: RegistrationInput) {
  const values = { ...input };
  for (const key of Object.keys(medicalProfileSchema.shape)) {
    const other = values[`${key}Other`];
    if (typeof values[key] === 'string' && values[key].toLowerCase() === 'other' && typeof other === 'string' && other.trim()) {
      values[key] = other.trim();
    }
  }
  return medicalProfileSchema.omit({ reasonForChange: true }).parse(values);
}

const builtinFields = new Set(Object.keys(createPatientSchema.shape));

export function additionalRegistrationFields(
  submission?: { values: Prisma.JsonValue; templateVersion: { snapshot: Prisma.JsonValue } } | null,
  overrides?: Prisma.JsonValue,
) {
  if (!submission) return [];
  const { fields = [] } = submission.templateVersion.snapshot as { fields?: SnapshotField[] };
  const values = submission.values as Record<string, Prisma.JsonValue>;
  const edits = (overrides ?? {}) as Record<string, Prisma.JsonValue>;
  return fields.filter((field) => !builtinFields.has(field.key) && isRegistrationFieldVisible(field, values))
    .map((field) => {
      const value = Object.hasOwn(edits, field.key) ? edits[field.key] : values[field.key];
      const proof = ['SIGNATURE', 'DECLARATION', 'IMAGE_UPLOAD', 'FILE_UPLOAD'].includes(field.type);
      const other = values[`${field.key}Other`];
      return {
        key: field.key, label: field.label, editable: !proof && !field.readOnly, type: field.type,
        value: proof ? (value ? 'Recorded' : null)
          : !Object.hasOwn(edits, field.key) && typeof value === 'string' && value.toLowerCase() === 'other' && typeof other === 'string' && other
            ? other : value ?? null,
      };
    });
}
