import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { checkoutId } from '../checkout/checkout.dto';
import { readFields, readRevision, readText } from '../staff/staff.dto';

function details(input: unknown, edit = false) {
  const data = readFields(
    input,
    edit ? ['name', 'description', 'revision'] : ['name', 'description'],
  );
  const name = readText(data.name, 100, 'Grade name');
  if (!name) throw new BadRequestException('Enter a grade name');
  return {
    name,
    description: readText(data.description ?? '', 500, 'Description') || null,
  };
}
function stale(): never {
  throw new ConflictException({
    code: 'stale',
    message: 'Grade or staff profile changed. Reload and try again.',
  });
}
function nextRevision(previous: Date) {
  return new Date(Math.max(Date.now(), +previous + 1));
}

// Assignment and retirement lock the same grade before checking active membership.
async function lockGrade(
  tx: Prisma.TransactionClient,
  id: string,
  revision: string,
) {
  await tx.$queryRaw`SELECT id FROM staff_grades WHERE id=${id}::uuid FOR UPDATE`;
  const grade = await tx.staffGrade.findUnique({ where: { id } });
  if (!grade) throw new NotFoundException('Grade not found');
  if (grade.updatedAt.toISOString() !== revision) stale();
  return grade;
}
@Controller('commissions/grades')
@RequireCapability('staff:manage')
export class GradesController {
  constructor(private readonly db: PrismaService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list() {
    const grades = await this.db.client.staffGrade.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      include: {
        _count: {
          select: {
            staff: { where: { archivedAt: null } },
            commissionRules: true,
          },
        },
      },
    });
    return grades.map((g) => ({
      id: g.id,
      name: g.name,
      description: g.description,
      revision: g.updatedAt.toISOString(),
      archived: !!g.archivedAt,
      members: g._count.staff,
      rules: g._count.commissionRules,
    }));
  }
  private async save(
    actorUserId: string,
    action: string,
    work: (
      tx: Prisma.TransactionClient,
    ) => Promise<{ id: string; changes: Prisma.InputJsonObject }>,
  ) {
    try {
      return await this.db.client.$transaction(async (tx) => {
        const { id, changes } = await work(tx);
        await tx.auditEvent.create({
          data: {
            actorUserId,
            action: 'staff.grade_' + action,
            targetType: action === 'assigned' ? 'Staff' : 'StaffGrade',
            targetId: id,
            changes,
          },
        });
        return { id };
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new ConflictException({
          code: 'duplicate',
          message: 'Grade name already exists',
        });
      throw e;
    }
  }
  @Post()
  create(@Body() input: unknown, @Req() req: AuthRequest) {
    const data = details(input);
    return this.save(
      authenticatedSession(req).user.id,
      'created',
      async (tx) => {
        const { id } = await tx.staffGrade.create({ data });
        return { id, changes: { name: data.name } };
      },
    );
  }
  @Post('assign/:staffId')
  assign(
    @Param('staffId') raw: string,
    @Body() input: unknown,
    @Req() req: AuthRequest,
  ) {
    const id = checkoutId(raw);
    const fields = readFields(input, ['revision', 'gradeId', 'gradeRevision']);
    const revision = readRevision(fields.revision);
    const gradeId = fields.gradeId === null ? null : checkoutId(fields.gradeId);
    return this.save(
      authenticatedSession(req).user.id,
      'assigned',
      async (tx) => {
        if (gradeId) {
          const grade = await lockGrade(
            tx,
            gradeId,
            readRevision(fields.gradeRevision),
          );
          if (grade.archivedAt) stale();
        }
        const staff = await tx.staff.findUnique({
          where: { id },
          select: { gradeId: true, updatedAt: true, archivedAt: true },
        });
        if (!staff) throw new NotFoundException();
        if (staff.archivedAt || staff.updatedAt.toISOString() !== revision)
          stale();
        if (staff.gradeId === gradeId)
          throw new BadRequestException('Choose a different grade');
        const result = await tx.staff.updateMany({
          where: { id, archivedAt: null, updatedAt: staff.updatedAt },
          data: { gradeId, updatedAt: nextRevision(staff.updatedAt) },
        });
        if (result.count !== 1) stale();
        return { id, changes: { previous: staff.gradeId, gradeId } };
      },
    );
  }
  @Post(':id/:action')
  change(
    @Param('id') raw: string,
    @Param('action') action: string,
    @Body() input: unknown,
    @Req() req: AuthRequest,
  ) {
    const id = checkoutId(raw);
    if (!['edit', 'archive', 'restore'].includes(action))
      throw new BadRequestException();
    const edit = action === 'edit' ? details(input, true) : null;
    const revision = readRevision(
      readFields(
        input,
        edit ? ['name', 'description', 'revision'] : ['revision'],
      ).revision,
    );
    return this.save(authenticatedSession(req).user.id, action, async (tx) => {
      const grade = await lockGrade(tx, id, revision);
      if (!!grade.archivedAt !== (action === 'restore')) stale();
      if (
        action === 'archive' &&
        (await tx.staff.count({ where: { gradeId: id, archivedAt: null } }))
      ) {
        throw new ConflictException({
          code: 'assigned',
          message: 'Reassign active staff before archiving',
        });
      }
      const updatedAt = nextRevision(grade.updatedAt);
      const data = edit ?? {
        archivedAt: action === 'archive' ? updatedAt : null,
      };
      await tx.staffGrade.update({
        where: { id },
        data: { ...data, updatedAt },
      });
      return {
        id,
        changes: { previousName: grade.name, name: edit?.name ?? grade.name },
      };
    });
  }
}
