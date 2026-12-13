import { billPhone } from './pdf-theme.js';

type SupplierSnapshot = { supplierName?: string | null; supplierAddress?: string | null; supplierPhone?: string | null; supplierGstin?: string | null; supplierRegistration?: string | null; branchPhone?: string | null; branch: { address: string; phone: string } };
type ClinicDetails = { clinicName?: string | null; legalName?: string | null; businessAddress?: string | null; city?: string | null; state?: string | null; postalCode?: string | null; businessPhone?: string | null; gstNumber?: string | null; registrationNumber?: string | null };

export function invoiceSupplier(invoice: SupplierSnapshot, settings: ClinicDetails, historical: boolean) {
  const choose = (current?: string | null, saved?: string | null) => historical ? (saved?.trim() || current?.trim() || '') : (current?.trim() || saved?.trim() || '');
  const configuredAddress = settings.businessAddress ? [settings.businessAddress, settings.city, settings.state, settings.postalCode].filter(Boolean).join(', ') : '';
  return {
    name: choose(settings.legalName || settings.clinicName, invoice.supplierName) || 'Revive Clinic',
    address: choose(configuredAddress, invoice.supplierAddress) || [invoice.branch.address, settings.city, settings.state, settings.postalCode].filter(Boolean).join(', '),
    phone: historical ? billPhone(invoice.supplierPhone, settings.businessPhone, invoice.branchPhone, invoice.branch.phone) : billPhone(settings.businessPhone, invoice.supplierPhone, invoice.branchPhone, invoice.branch.phone),
    gstin: choose(settings.gstNumber, invoice.supplierGstin).toUpperCase(),
    registration: choose(settings.registrationNumber, invoice.supplierRegistration),
  };
}
