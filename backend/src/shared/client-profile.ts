import { z } from 'zod';

export const patientDeclaration = 'Above Given Information Is True To The Best Of My Knowledge.';
export const sexOptions = ['MALE', 'FEMALE', 'OTHER'] as const;
export const maritalOptions = ['Single', 'Married', 'Separated', 'Divorced', 'Widowed', 'Prefer not to say'] as const;
export const menstrualOptions = ['Regular', 'Irregular', 'Not Applicable'] as const;
export const pregnancyOptions = ['Yes', 'No', 'Not Applicable'] as const;
export const medicalHistoryOptions = ['HT', 'DM', 'Thyroid', 'Allergies', 'Asthma', 'Any Other'] as const;
export const concernOptions = ['Acne', 'Acne scars', 'Pigmentation', 'Dry skin', 'Skin ageing', 'Unwanted hair', 'Hair loss', 'Dandruff', 'Scalp concerns'];
export const occupationOptions = ['Business owner', 'Employed', 'Healthcare', 'Homemaker', 'Retired', 'Self-employed', 'Student', 'Teacher', 'Other'];
export const clinicDateLabel = (value = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
const text = z.string().trim().max(1200);
const choice = z.enum(['', 'Yes', 'No']);
const answers = z.array(z.string().trim().min(1).max(1200)).max(30).transform((items) => [...new Set(items)]);
export const signatureSchema = z.string().max(200_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/, 'Draw a signature in the signature box');

export const clientProfileSchema = z.object({
  referredBy: text,
  fullName: z.string().trim().min(2, 'Enter the patient name').max(160),
  age: z.union([z.literal(''), z.number().int().min(0).max(120)]),
  sex: z.union([z.literal(''), z.enum(sexOptions)]),
  mobile: z.string().trim().max(30).refine((value) => /^[+\d\s().-]+$/.test(value) && value.replace(/\D/g, '').length >= 8 && value.replace(/\D/g, '').length <= 15, 'Enter a valid contact number'),
  address: text,
  maritalStatus: text,
  occupation: text,
  concerns: answers,
  medicalHistory: answers,
  medications: text,
  drugAllergy: choice,
  drugAllergyDetails: text,
  scarHistory: choice,
  scarDetails: text,
  productsUsed: text,
  menstrualHistory: z.union([z.literal(''), z.enum(menstrualOptions)]),
  pregnancy: z.union([z.literal(''), z.enum(pregnancyOptions)]),
  declaration: z.boolean(),
  signature: z.union([z.literal(''), signatureSchema]),
}).superRefine((values, context) => {
  if (values.signature && !values.declaration) context.addIssue({ code: 'custom', path: ['declaration'], message: 'Confirm the patient declaration before signing' });
}).transform((values) => ({
  ...values,
  drugAllergyDetails: values.drugAllergy === 'Yes' ? values.drugAllergyDetails : '',
  scarDetails: values.scarHistory === 'Yes' ? values.scarDetails : '',
  menstrualHistory: values.sex === 'FEMALE' ? values.menstrualHistory : '' as const,
  pregnancy: values.sex === 'FEMALE' ? values.pregnancy : '' as const,
}));

export const newClientProfileSchema = clientProfileSchema.superRefine((values, context) => {
  if (!values.declaration) context.addIssue({ code: 'custom', path: ['declaration'], message: 'Confirm the patient declaration' });
  if (!values.signature) context.addIssue({ code: 'custom', path: ['signature'], message: 'Add the patient signature' });
});

export type ClientProfileValues = z.output<typeof clientProfileSchema>;
export const emptyClientProfile: ClientProfileValues = {
  referredBy: '', fullName: '', age: '', sex: '', mobile: '', address: '', maritalStatus: '', occupation: '',
  concerns: [], medicalHistory: [], medications: '', drugAllergy: '', drugAllergyDetails: '', scarHistory: '', scarDetails: '',
  productsUsed: '', menstrualHistory: '', pregnancy: '', declaration: false, signature: '',
};
