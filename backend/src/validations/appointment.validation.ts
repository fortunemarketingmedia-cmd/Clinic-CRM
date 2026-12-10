import { AppointmentResource, AppointmentStatus, AppointmentType, EnquirySource } from '@prisma/client';
import { z } from 'zod';
import { clinicDate } from '../utils/clinic-time.js';

export const createAppointmentSchema = z.object({
  leadId: z.string().min(1).optional(),
  name: z.string().min(2).optional(),
  mobile: z.string().min(8).optional(),
  address: z.string().optional(),
  source: z.enum([EnquirySource.WEBSITE, EnquirySource.PHONE_CALL, EnquirySource.WALK_IN]).default(EnquirySource.PHONE_CALL),
  branchId: z.string().min(1),
  appointmentAt: clinicDate(),
  appointmentType: z.nativeEnum(AppointmentType).default(AppointmentType.CLINIC_VISIT),
  resourceType: z.nativeEnum(AppointmentResource).default(AppointmentResource.CONSULTATION),
  roomNumber: z.coerce.number().int().min(1).max(4).optional(),
  notes: z.string().optional(),
  serviceId: z.string().optional(),
  durationMinutes: z.coerce.number().int().min(5).max(480).optional(),
  bufferMinutes: z.coerce.number().int().min(0).max(120).optional(),
  doctorId: z.string().optional(),
  therapistId: z.string().optional(),
  counsellorId: z.string().optional(),
  resourceId: z.string().optional(),
  equipmentId: z.string().optional(),
  bookingSource: z.string().optional(),
  bookingChannel: z.string().optional(),
}).refine((value) => Boolean(value.leadId || (value.name && value.mobile)), {
  message: 'Either an existing lead or appointment contact details are required',
}).refine((value) => value.resourceType !== AppointmentResource.TREATMENT_ROOM || Boolean(value.roomNumber), {
  message: 'Room number is required for treatment room bookings',
  path: ['roomNumber'],
});

export const updateAppointmentSchema = z
  .object({
    name: z.string().trim().min(2).optional(),
    mobile: z.string().trim().min(8).optional(),
    address: z.string().optional(),
    source: z.nativeEnum(EnquirySource).optional(),
    branchId: z.string().min(1).optional(),
    appointmentAt: clinicDate().optional(),
    appointmentType: z.nativeEnum(AppointmentType).optional(),
    resourceType: z.nativeEnum(AppointmentResource).optional(),
    roomNumber: z.coerce.number().int().min(1).max(4).nullable().optional(),
    status: z.nativeEnum(AppointmentStatus).optional(),
    notes: z.string().optional(),
    serviceId: z.string().nullable().optional(),
    durationMinutes: z.coerce.number().int().min(5).max(480).optional(),
    bufferMinutes: z.coerce.number().int().min(0).max(120).optional(),
    doctorId: z.string().nullable().optional(),
    therapistId: z.string().nullable().optional(),
    counsellorId: z.string().nullable().optional(),
    resourceId: z.string().nullable().optional(),
    equipmentId: z.string().nullable().optional(),
    cancellationReason: z.string().optional(),
    noShowReason: z.string().optional(),
    rescheduleReason: z.string().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export const appointmentQuerySchema = z.object({
  branchId: z.string().optional(),
  status: z.nativeEnum(AppointmentStatus).optional(),
  dateFrom: clinicDate().optional(),
  dateTo: clinicDate().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(500),
});
