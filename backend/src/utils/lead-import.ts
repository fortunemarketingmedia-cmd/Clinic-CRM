import { readSheet } from 'read-excel-file/node';
import type { z } from 'zod';
import { normalizeMobile } from './identity.js';
import { HttpError } from './http-error.js';
import { createLeadSchema } from '../validations/lead.validation.js';

type LeadInput = z.output<typeof createLeadSchema>;
type ImportRow = { row: number } & ({ lead: LeadInput } | { message: string });

const aliases = {
  name: ['name', 'full name', 'lead name'],
  mobile: ['mobile', 'mobile number', 'phone', 'phone number', 'contact number'],
  email: ['email', 'email address'],
  address: ['address'],
  source: ['source', 'enquiry source'],
  priority: ['priority'],
  interestedTreatment: ['interested treatment', 'treatment'],
  followupNotes: ['followup notes', 'follow up notes', 'notes'],
} as const;

const clean = (value: unknown) => String(value ?? '').trim();
const headerKey = (value: unknown) => clean(value).toLowerCase().replace(/[ _-]+/g, '');
const enumKey = (value: string | undefined) => value?.toUpperCase().replace(/[\s-]+/g, '_');

function parseCsv(input: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let state: 'plain' | 'quoted' | 'closed' = 'plain';
  const endCell = () => { row.push(cell); cell = ''; state = 'plain'; };
  const endRow = () => { endCell(); rows.push(row); row = []; };

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (state === 'quoted') {
      if (char !== '"') cell += char;
      else if (input[index + 1] === '"') { cell += '"'; index += 1; }
      else state = 'closed';
    } else if (char === ',') endCell();
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && input[index + 1] === '\n') index += 1;
      endRow();
    } else if (state === 'closed' || (char === '"' && cell)) {
      throw new HttpError(400, `Invalid CSV quoting in row ${rows.length + 1}`);
    } else if (char === '"') state = 'quoted';
    else cell += char;
    if (rows.length > 1000 || row.length >= 100) throw new HttpError(400, 'Use up to 100 columns and remove trailing blank rows.');
  }
  if (state === 'quoted') throw new HttpError(400, `Unclosed quote in CSV row ${rows.length + 1}`);
  if (row.length || cell || state === 'closed') endRow();
  return rows;
}

export async function parseLeadImport(file: { originalname: string; buffer: Buffer }, branchId: string): Promise<ImportRow[]> {
  const name = file.originalname.toLowerCase();
  if (!name.endsWith('.csv') && !name.endsWith('.xlsx')) throw new HttpError(400, 'Choose a CSV or Excel (.xlsx) file');
  const rows = name.endsWith('.csv')
    ? parseCsv(file.buffer.toString('utf8').replace(/^\uFEFF/, ''))
    : await readSheet(file.buffer, 1).catch(() => { throw new HttpError(400, 'The Excel file could not be read. Save it as .xlsx and try again.'); });

  const headerIndex = rows.findIndex((row) => row.some(clean));
  if (headerIndex < 0) throw new HttpError(400, 'The file is empty');
  const headers = rows[headerIndex].map(headerKey);
  const indices = Object.fromEntries(Object.entries(aliases).map(([field, names]) => {
    const accepted = names.map(headerKey);
    const matches = headers.flatMap((header, index) => accepted.includes(header) ? [index] : []);
    if (matches.length > 1) throw new HttpError(400, `Use only one column for ${names[0]}`);
    return [field, matches[0] ?? -1];
  })) as Record<keyof typeof aliases, number>;
  if (indices.name < 0 || indices.mobile < 0) throw new HttpError(400, 'The header row must include Name and Mobile columns');

  const items = rows.slice(headerIndex + 1).flatMap<ImportRow>((cells, index) => {
    if (!cells.some(clean)) return [];
    const row = headerIndex + index + 2;
    const column = (field: keyof typeof aliases) => clean(cells[indices[field]]) || undefined;
    const mobile = column('mobile') ?? '';
    if (!/^\+?[\d\s().-]+$/.test(mobile) || normalizeMobile(mobile).length < 8 || mobile.replace(/\D/g, '').length > 15) {
      return [{ row, message: 'Enter a valid mobile number (8–15 digits).' }];
    }
    const values = {
      name: column('name'),
      mobile,
      email: column('email'),
      address: column('address'),
      interestedTreatment: column('interestedTreatment'),
      followupNotes: column('followupNotes'),
      source: enumKey(column('source')) ?? 'OTHER',
      priority: enumKey(column('priority')),
      branchId,
    };
    if (Object.values(values).some((value) => (value?.length ?? 0) > 2000)) {
      return [{ row, message: 'Keep each value within 2,000 characters.' }];
    }
    const valid = createLeadSchema.safeParse(values);
    if (!valid.success) {
      const fields = valid.error.issues.map(({ path }) => aliases[path[0] as keyof typeof aliases]?.[0] ?? 'lead details');
      return [{ row, message: `Check ${fields.join(', ')}.` }];
    }
    return [{ row, lead: valid.data }];
  });
  if (!items.length) throw new HttpError(400, 'Include at least one lead below the header row');
  if (items.length > 250) throw new HttpError(400, 'Import up to 250 leads per file');
  return items;
}
