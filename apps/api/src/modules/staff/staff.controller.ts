import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import {
  parseStaffArchive,
  parseStaffAccount,
  parseStaffAccountAccess,
  parseStaffCreate,
  parseStaffId,
  parseStaffPasswordReset,
  parseStaffQuery,
  parseStaffServiceUpdate,
  parseStaffUpdate,
} from './staff.dto';
import { StaffService } from './staff.service';
import { StaffAccountService } from './staff-account.service';
import { StaffAssignmentsService } from './staff-assignments.service';
import { StaffScheduleService } from './staff-schedule.service';
import {
  parseScheduleCancel,
  parseScheduleCreate,
  parseScheduleEnd,
} from './staff-schedule.dto';

@Controller('staff')
@RequireCapability('staff:manage')
export class StaffController {
  constructor(
    private readonly staff: StaffService,
    private readonly accounts: StaffAccountService,
    private readonly assignments: StaffAssignmentsService,
    private readonly schedule: StaffScheduleService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query() query: Record<string, unknown>) {
    return this.staff.list(parseStaffQuery(query));
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  create(@Req() request: AuthRequest, @Body() body: unknown) {
    return this.staff.create(
      parseStaffCreate(body),
      authenticatedSession(request).user.id,
    );
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  get(@Param('id') id: string) {
    return this.staff.get(parseStaffId(id));
  }

  @Get(':id/services')
  @Header('Cache-Control', 'no-store')
  getAssignments(@Param('id') id: string) {
    return this.assignments.list(parseStaffId(id));
  }

  @Get(':id/schedule')
  @Header('Cache-Control', 'no-store')
  getSchedule(@Param('id') id: string) {
    return this.schedule.list(parseStaffId(id));
  }

  @Post(':id/schedule')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async createSchedule(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthRequest,
  ) {
    await this.schedule.create(
      parseStaffId(id),
      parseScheduleCreate(body),
      authenticatedSession(request).user.id,
    );
  }

  @Post(':id/schedule/:scheduleId/end')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async endSchedule(
    @Param('id') id: string,
    @Param('scheduleId') scheduleId: string,
    @Body() body: unknown,
    @Req() request: AuthRequest,
  ) {
    await this.schedule.change(
      parseStaffId(id),
      parseStaffId(scheduleId),
      {
        type: 'end',
        ...parseScheduleEnd(body),
      },
      authenticatedSession(request).user.id,
    );
  }

  @Post(':id/schedule/:scheduleId/cancel')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async cancelSchedule(
    @Param('id') id: string,
    @Param('scheduleId') scheduleId: string,
    @Body() body: unknown,
    @Req() request: AuthRequest,
  ) {
    await this.schedule.change(
      parseStaffId(id),
      parseStaffId(scheduleId),
      {
        type: 'cancel',
        revision: parseScheduleCancel(body),
      },
      authenticatedSession(request).user.id,
    );
  }

  @Patch(':id/services/:serviceId')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async updateAssignment(
    @Param('id') id: string,
    @Param('serviceId') serviceId: string,
    @Req() request: AuthRequest,
    @Body() body: unknown,
  ): Promise<void> {
    await this.assignments.setActive(
      parseStaffId(id),
      parseStaffId(serviceId),
      parseStaffServiceUpdate(body),
      authenticatedSession(request).user.id,
    );
  }

  @Patch(':id')
  @Header('Cache-Control', 'no-store')
  update(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { fields, revision } = parseStaffUpdate(body);
    return this.staff.update(
      parseStaffId(id),
      fields,
      revision,
      authenticatedSession(request).user.id,
    );
  }

  @Post(':id/archive')
  @Header('Cache-Control', 'no-store')
  archive(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.staff.archive(
      parseStaffId(id),
      parseStaffArchive(body),
      authenticatedSession(request).user.id,
    );
  }

  @Post(':id/account')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async createAccount(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<void> {
    if (!request.is('application/json')) {
      throw new UnsupportedMediaTypeException(
        'Use an application/json request',
      );
    }
    await this.accounts.create(
      parseStaffId(id),
      parseStaffAccount(body),
      authenticatedSession(request).user.id,
    );
  }

  @Patch(':id/account')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async setAccountAccess(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<void> {
    await this.accounts.setAccess(
      parseStaffId(id),
      parseStaffAccountAccess(body),
      authenticatedSession(request).user.id,
    );
  }

  @Post(':id/account/reset-password')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async resetPassword(
    @Req() request: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<void> {
    if (!request.is('application/json')) {
      throw new UnsupportedMediaTypeException(
        'Use an application/json request',
      );
    }
    await this.accounts.resetPassword(
      parseStaffId(id),
      parseStaffPasswordReset(body),
      authenticatedSession(request).user.id,
    );
  }
}
