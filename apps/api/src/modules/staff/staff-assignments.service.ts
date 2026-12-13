import {
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import type { parseStaffServiceUpdate } from './staff.dto';

const serviceSelect = {
  id: true,
  name: true,
  code: true,
  active: true,
  category: { select: { name: true, active: true } },
} as const;

function toService({
  active,
  category,
  ...service
}: Prisma.ServiceGetPayload<{ select: typeof serviceSelect }>) {
  return {
    ...service,
    categoryName: category.name,
    serviceActive: active && category.active,
  };
}

function assignmentConflict(code: string, message: string) {
  return new ConflictException({ code, message });
}

@Injectable()
export class StaffAssignmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(staffId: string) {
    try {
      const profile = await this.prisma.client.staff.findUnique({
        where: { id: staffId },
        select: {
          archivedAt: true,
          serviceAssignments: {
            select: {
              active: true,
              updatedAt: true,
              service: { select: serviceSelect },
            },
            orderBy: [
              { service: { name: 'asc' } },
              { service: { code: 'asc' } },
              { serviceId: 'asc' },
            ],
          },
        },
      });
      if (!profile) throw new NotFoundException('Staff profile not found');
      const available = profile.archivedAt
        ? []
        : await this.prisma.client.service.findMany({
            where: {
              active: true,
              category: { active: true },
              staffAssignments: { none: { staffId } },
            },
            select: serviceSelect,
            orderBy: [{ name: 'asc' }, { code: 'asc' }, { id: 'asc' }],
          });
      return {
        available: available.map(toService),
        assignments: profile.serviceAssignments.map(
          ({ service, active, updatedAt }) => ({
            ...toService(service),
            active,
            revision: updatedAt.toISOString(),
          }),
        ),
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Staff service assignments are unavailable',
      );
    }
  }

  async setActive(
    staffId: string,
    serviceId: string,
    { active, revision }: ReturnType<typeof parseStaffServiceUpdate>,
    actorUserId: string,
  ) {
    try {
      await this.prisma.client.$transaction(async (tx) => {
        // Use the same staff row as profile edits and archiving.
        const [profile] = await tx.$queryRaw<{ archivedAt: Date | null }[]>`
          SELECT "archived_at" AS "archivedAt" FROM "staff"
          WHERE "id" = ${staffId}::uuid FOR UPDATE
        `;
        if (!profile) throw new NotFoundException('Staff profile not found');
        if (profile.archivedAt) {
          throw assignmentConflict(
            'staff_archived',
            'This staff profile is archived',
          );
        }

        // Hold service status stable until the assignment is saved.
        const [service] = await tx.$queryRaw<{ available: boolean }[]>`
          SELECT s."active" AND c."active" AS "available"
          FROM "services" s JOIN "service_categories" c ON c."id" = s."category_id"
          WHERE s."id" = ${serviceId}::uuid FOR SHARE OF s
        `;
        if (!service) throw new NotFoundException('Service not found');

        const current = await tx.staffService.findUnique({
          where: { staffId_serviceId: { staffId, serviceId } },
          select: { id: true, active: true, updatedAt: true },
        });
        if ((current?.active ?? false) === active) return;
        if ((current?.updatedAt.toISOString() ?? null) !== revision) {
          throw assignmentConflict(
            'staff_assignment_stale',
            'Reload the profile before changing this assignment',
          );
        }
        if (active && !service.available) {
          throw assignmentConflict(
            'staff_service_inactive',
            'This service is inactive in the catalog',
          );
        }

        const row = current
          ? await tx.staffService.update({
              where: { id: current.id },
              data: {
                active,
                updatedAt: new Date(
                  Math.max(Date.now(), current.updatedAt.getTime() + 1),
                ),
              },
              select: { id: true },
            })
          : await tx.staffService.create({
              data: { staffId, serviceId, active },
              select: { id: true },
            });
        const action = current
          ? active
            ? 'staff.service_reactivated'
            : 'staff.service_deactivated'
          : 'staff.service_assigned';
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action,
            targetType: 'StaffService',
            targetId: row.id,
            changes: { staffId, serviceId, active },
          },
        });
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException(
        'Could not save the service assignment',
      );
    }
  }
}
