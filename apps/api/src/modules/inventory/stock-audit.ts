import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { salonClock, salonInstant, parseSalonDate } from '../schedule-clock';

type Entry = {
  id: string;
  at: Date;
  productId: string;
  sku: string;
  name: string;
  location: string;
  actor: string;
  kind: string;
  unit: string;
  expected: string | null;
  counted: string | null;
  variance: string;
  reason: string;
  cost: string | null;
};
type Missing = {
  productId: string;
  sku: string;
  name: string;
  location: string;
};
export function stockAudit(db: PrismaService, month: unknown, page: unknown) {
  const current = salonClock().date.toISOString().slice(0, 7);
  const selected = month ?? current;
  if (
    typeof selected !== 'string' ||
    !/^20\d\d-\d\d$/.test(selected) ||
    selected > current ||
    typeof page !== 'string' ||
    !/^\d{1,6}$/.test(page) ||
    Number(page) < 1
  )
    throw new BadRequestException();
  const date = parseSalonDate(selected + '-01');
  if (!date) throw new BadRequestException();
  const start = salonInstant(date, 0);
  date.setUTCMonth(date.getUTCMonth() + 1);
  const end = salonInstant(date, 0),
    offset = (Number(page) - 1) * 30;
  return db.client.$transaction(
    async (tx) => {
      const coverage = Prisma.sql`
 WITH scope AS (
 SELECT p.id,p.name,p.sku,l.code FROM products p CROSS JOIN stock_locations l
 WHERE p.active AND p.created_at<${end} AND l.archived_at IS NULL AND
 (l.code='RETAIL' OR (l.code='BACK_BAR' AND EXISTS(SELECT FROM stock_transfers t WHERE t.product_id=p.id AND t.created_at<${end})))
 ), checked AS (
 SELECT DISTINCT c.product_id AS id,l.code FROM stock_changes c JOIN stock_locations l ON l.id=c.location_id WHERE c.kind='COUNT' AND c.created_at>=${start} AND c.created_at<${end}
 ), pairs AS (SELECT s.*,c.id IS NOT NULL AS done FROM scope s LEFT JOIN checked c USING(id,code))`;
      const [counts] = await tx.$queryRaw<
        { total: number; checked: number }[]
      >`${coverage} SELECT count(*)::int AS total,count(*) FILTER(WHERE done)::int AS checked FROM pairs`;
      const missing = await tx.$queryRaw<
        Missing[]
      >`${coverage} SELECT id AS "productId",sku,name,code AS location FROM pairs WHERE NOT done ORDER BY name,id,code LIMIT 31 OFFSET ${offset}`;
      const entries = await tx.$queryRaw<Entry[]>`
 SELECT a.id,a.at,a.product_id AS "productId",p.sku,p.name,l.code AS location,u.email AS actor,a.kind,a.unit,
 a.expected::text,a.counted::text,a.variance::text,a.reason,a.cost::text
 FROM stock_audit_entries a JOIN products p ON p.id=a.product_id JOIN users u ON u.id=a.actor_id JOIN stock_locations l ON l.id=a.location_id
 WHERE a.at>=${start} AND a.at<${end} ORDER BY a.at DESC,a.id DESC LIMIT 31 OFFSET ${offset}`;
      const totals = await tx.$queryRaw<
        { kind: string; records: number; known: string; unknown: number }[]
      >`
 SELECT kind,count(*)::int AS records,coalesce(sum(cost),0)::text AS known,count(*) FILTER(WHERE cost IS NULL)::int AS unknown
 FROM stock_audit_entries WHERE at>=${start} AND at<${end} GROUP BY kind ORDER BY kind`;
      return {
        current,
        month: selected,
        ...counts,
        totals,
        missing: missing.slice(0, 30),
        entries: entries.slice(0, 30),
        hasNext: missing.length > 30 || entries.length > 30,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}
