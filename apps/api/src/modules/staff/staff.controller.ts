import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import {
  parseStaffArchive,
  parseStaffCreate,
  parseStaffId,
  parseStaffQuery,
  parseStaffUpdate,
} from './staff.dto';
import { StaffService } from './staff.service';

@Controller('staff')
@RequireCapability('staff:manage')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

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
}
