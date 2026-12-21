import { Prisma } from '@prisma/client';
import { prisma } from '../config/db.js';

type TreatmentQuery = { branchId?: string; search?: string; page: number; pageSize: number; view: 'ongoing' | 'history' };
type TreatmentCourse = {
  treatmentName: string;
  consentStatus: 'SIGNED' | 'PENDING' | 'REQUIRED';
  sittings: number;
  completedSittings: number;
  cancelledSittings: number;
  archived: boolean;
  lastActivity: string;
};
type PatientTreatments = {
  patientId: string;
  patientName: string;
  patientNo: string;
  mobile: string;
  branchName: string;
  lastActivity: string;
  treatments: TreatmentCourse[];
};

export async function listPatientTreatments({ branchId, search, page, pageSize, view }: TreatmentQuery) {
  const history = view === 'history';
  // Courses have no completion flag. A completed sitting belongs in history even while its course is ongoing.
  const [result] = await prisma.$queryRaw<Array<{ total: number; data: PatientTreatments[] }>>`
    WITH patients AS (
      SELECT p.id, p."fullName", p."patientNo", p.mobile, p.status, b.name AS "branchName"
      FROM "Patient" p
      JOIN "Branch" b ON b.id = p."branchId"
      WHERE p."deletedAt" IS NULL
        ${history ? Prisma.empty : Prisma.sql`AND p.status = 'ACTIVE'`}
        ${branchId ? Prisma.sql`AND p."branchId" = ${branchId}` : Prisma.empty}
    ), activity AS (
      SELECT s."patientId", s."procedureName" AS name, s."updatedAt" AS activity_at,
        NULL::text AS consent, true AS sitting, s.status = 'COMPLETED' AS completed, s.status = 'CANCELLED' AS cancelled
      FROM "ProcedureSession" s
      JOIN patients p ON p.id = s."patientId"
      WHERE s."deletedAt" IS NULL
        ${history ? Prisma.empty : Prisma.sql`AND s.status <> 'CANCELLED'`}
      UNION ALL
      SELECT c."patientId", c."treatmentName", COALESCE(c."withdrawnAt", c."signedAt"),
        c.status::text, false, false, false
      FROM "ConsentRecord" c
      JOIN patients p ON p.id = c."patientId"
      WHERE c."treatmentName" IS NOT NULL AND c."treatmentName" <> ''
    ), courses AS (
      SELECT a."patientId",
        a.name AS "treatmentName",
        (CASE WHEN r."patientId" IS NOT NULL OR p.status <> 'ACTIVE'
          THEN GREATEST(MAX(a.activity_at), r."removedAt")
          WHEN ${history} THEN MAX(a.activity_at) FILTER (WHERE a.completed OR a.cancelled)
          ELSE MAX(a.activity_at) END) AT TIME ZONE 'UTC' AS "lastActivity",
        (r."patientId" IS NOT NULL OR p.status <> 'ACTIVE') AS archived,
        COUNT(*) FILTER (WHERE a.sitting)::int AS sittings,
        COUNT(*) FILTER (WHERE a.completed)::int AS "completedSittings",
        COUNT(*) FILTER (WHERE a.cancelled)::int AS "cancelledSittings",
        CASE WHEN BOOL_OR(a.consent = 'SIGNED') THEN 'SIGNED'
             WHEN BOOL_OR(a.consent = 'PENDING') THEN 'PENDING' ELSE 'REQUIRED' END AS "consentStatus"
      FROM activity a
      JOIN patients p ON p.id = a."patientId"
      LEFT JOIN "PatientTreatmentRemoval" r ON r."patientId" = a."patientId" AND r."treatmentName" = a.name
      ${history ? Prisma.empty : Prisma.sql`WHERE r."patientId" IS NULL`}
      GROUP BY a."patientId", a.name, r."patientId", r."removedAt", p.status
      ${history ? Prisma.sql`HAVING r."patientId" IS NOT NULL OR p.status <> 'ACTIVE' OR BOOL_OR(a.completed OR a.cancelled)` : Prisma.empty}
    ), matching_patients AS (
      SELECT p.id AS "patientId", p."fullName" AS "patientName", p."patientNo", p.mobile, p."branchName",
        MAX(c."lastActivity") AS "lastActivity"
      FROM patients p
      JOIN courses c ON c."patientId" = p.id
      GROUP BY p.id, p."fullName", p."patientNo", p.mobile, p."branchName"
      ${search ? Prisma.sql`HAVING BOOL_OR(
        POSITION(LOWER(${search}) IN LOWER(CONCAT_WS(' ', p."fullName", p."patientNo", p.mobile, c."treatmentName"))) > 0
      )` : Prisma.empty}
    ), page_rows AS (
      SELECT * FROM matching_patients
      ORDER BY "lastActivity" DESC, "patientId"
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    )
    SELECT (SELECT COUNT(*)::int FROM matching_patients) AS total,
      COALESCE(JSONB_AGG(
        TO_JSONB(p) || JSONB_BUILD_OBJECT('treatments', c.treatments)
        ORDER BY p."lastActivity" DESC, p."patientId"
      ), '[]'::jsonb) AS data
    FROM page_rows p
    CROSS JOIN LATERAL (
      SELECT JSONB_AGG(
        TO_JSONB(course) - 'patientId' ORDER BY course."lastActivity" DESC, course."treatmentName"
      ) AS treatments
      FROM courses course
      WHERE course."patientId" = p."patientId"
    ) c
  `;
  return { data: result.data, meta: { page, pageSize, total: result.total, totalPages: Math.ceil(result.total / pageSize) } };
}
