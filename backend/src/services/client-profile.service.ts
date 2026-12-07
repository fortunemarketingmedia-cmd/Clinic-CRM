import sharp from 'sharp';
import type { MedicalProfile, Prisma } from '@prisma/client';
import { menstrualOptions, patientDeclaration, pregnancyOptions, type ClientProfileValues } from '../shared/client-profile.js';
import { HttpError } from '../utils/http-error.js';
import type { MedicalProfileData } from '../repositories/patient.repository.js';

export const latestIntakeAttestation = {
  orderBy: [{ signedAt: 'desc' as const }, { id: 'desc' as const }],
  take: 1,
  select: { declaration: true, signature: true, signedAt: true },
};

export function legacyDeclaration(values?: Prisma.JsonValue) {
  return Boolean(values && typeof values === 'object' && !Array.isArray(values) && values.declaration === true);
}

export async function intakeAttestation(values: ClientProfileValues) {
  const { signature, ...answers } = values;
  try {
    const image = sharp(Buffer.from(signature.slice('data:image/png;base64,'.length), 'base64'), { limitInputPixels: 2_000_000 });
    const metadata = await image.metadata();
    if (metadata.format !== 'png' || !metadata.hasAlpha) throw new Error('Expected a transparent PNG');
    const { channels } = await image.stats();
    const alpha = channels[3];
    if (!alpha?.max || alpha.min === alpha.max) throw new Error('Expected drawn ink');
    const png = await image.png().toBuffer();
    return { declaration: patientDeclaration, answers, signature: `data:image/png;base64,${png.toString('base64')}` };
  } catch {
    throw new HttpError(400, 'Draw a valid patient signature');
  }
}

export type IntakeAttestation = Awaited<ReturnType<typeof intakeAttestation>>;

export function profileDemographics(values: ClientProfileValues) {
  return {
    fullName: values.fullName, mobile: values.mobile, age: values.age === '' ? null : values.age,
    sex: values.sex || null, address: values.address || null, maritalStatus: values.maritalStatus || null, occupation: values.occupation || null,
  };
}

const answerText = (answer: string, details: string) => answer === 'Yes' && details ? `Yes — ${details}` : answer;

function preserveUnlisted(value: string, previous: string | null | undefined, options: readonly string[]) {
  if (value) return value;
  return previous && !options.some((option) => option.toLowerCase() === previous.toLowerCase()) ? undefined : '';
}

export function profileMedicalFields(values: ClientProfileValues, existing?: MedicalProfile | null): MedicalProfileData {
  // A previously recorded free-text answer stays intact until a new response is chosen.
  const answer = (value: string, details: string, previous?: string) => {
    if (value) return answerText(value, details);
    return previous && !/^(yes|no)(\s+[—–:-]|$)/i.test(previous) ? undefined : '';
  };
  const concerns = values.concerns;
  const previousHair = existing?.hairConcern?.split('\n').filter(Boolean) ?? [];
  const hair = concerns.filter((item) => previousHair.includes(item));
  const skin = concerns.filter((item) => !previousHair.includes(item));
  const women = values.sex === 'FEMALE';
  return {
    referredBy: values.referredBy, skinConcern: skin.join('\n'), hairConcern: hair.join('\n'),
    medicalHistory: values.medicalHistory.join('\n'), currentMedications: values.medications,
    allergyToDrugs: answer(values.drugAllergy, values.drugAllergyDetails, existing?.allergyToDrugs ?? undefined),
    keloidOrHypertrophicScar: answer(values.scarHistory, values.scarDetails, existing?.keloidOrHypertrophicScar ?? undefined),
    productsCurrentlyUsed: values.productsUsed,
    menstrualHistory: women ? preserveUnlisted(values.menstrualHistory, existing?.menstrualHistory, menstrualOptions) : undefined,
    pregnancyStatus: women ? preserveUnlisted(values.pregnancy, existing?.pregnancyStatus, [...pregnancyOptions, 'Pregnant', 'Not pregnant']) : undefined,
  };
}
