import { HttpError } from '../utils/http-error.js';

export const gstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/;

// The first two digits of a GSTIN are the state code.
const gstStates: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana',
  '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland',
  '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};

export type SupplyDetails = { placeOfSupplyState?: string; placeOfSupplyCode?: string; taxKind?: string };

/**
 * Tax details for a GST bill. Treatment is supplied where the clinic performs it, so unless a request says
 * otherwise the place of supply is the clinic's own state (from its GSTIN) and the tax is CGST + SGST.
 */
export function gstSupply(taxAmount: number, settings: { gstNumber?: string | null; state?: string | null }, details: SupplyDetails): SupplyDetails {
  if (taxAmount <= 0) return {};
  const gstin = (settings.gstNumber ?? '').trim().toUpperCase();
  if (!gstinPattern.test(gstin)) throw new HttpError(400, 'Enter the clinic GSTIN in Settings > Clinic profile before creating a GST bill');
  const clinicCode = gstin.slice(0, 2);
  const placeOfSupplyCode = details.placeOfSupplyCode ?? clinicCode;
  const placeOfSupplyState = details.placeOfSupplyState ?? gstStates[placeOfSupplyCode] ?? (placeOfSupplyCode === clinicCode ? settings.state?.trim() : undefined);
  const expectedKind = placeOfSupplyCode === clinicCode ? 'CGST_SGST' : 'IGST';
  if (details.taxKind && details.taxKind !== expectedKind) throw new HttpError(400, 'Select CGST and SGST for the supplier state, or IGST for another state');
  return { placeOfSupplyState: placeOfSupplyState || undefined, placeOfSupplyCode, taxKind: expectedKind };
}
