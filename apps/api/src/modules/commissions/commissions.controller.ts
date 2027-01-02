import {
  Controller,
  StreamableFile,
  BadRequestException,
  Get,
  Post,
  Body,
  Query,
  Req,
  Header,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { readReportPeriod, readPeriod, readRule } from './commissions.dto';
import { CommissionsService } from './commissions.service';

@Controller()
export class CommissionsController {
  constructor(private readonly commissions: CommissionsService) {}
  @Get('commissions/rules')
  @RequireCapability('commissions:manage')
  @Header('Cache-Control', 'no-store')
  rules() {
    return this.commissions.rules();
  }
  @Post('commissions/rules')
  @RequireCapability('commissions:manage')
  @Header('Cache-Control', 'no-store')
  publish(@Body() input: unknown, @Req() request: AuthRequest) {
    return this.commissions.publish(
      readRule(input),
      authenticatedSession(request).user.id,
    );
  }
  @Get('commissions/report')
  @RequireCapability('commissions:manage')
  @Header('Cache-Control', 'no-store')
  report(@Query() query: unknown) {
    return this.commissions.report(readReportPeriod(query));
  }
  @Post('commissions/report/export')
  @RequireCapability('commissions:manage')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(
    @Query() query: Record<string, unknown>,
    @Req() request: AuthRequest,
  ) {
    const { format, ...filters } = query;
    if ((format !== 'pdf' && format !== 'xlsx') || 'page' in filters)
      throw new BadRequestException('Invalid commission export');
    const { file, type, name } = await this.commissions.download(
      readReportPeriod(filters),
      format,
      authenticatedSession(request).user.id,
    );
    return new StreamableFile(file, {
      type,
      disposition: 'attachment; filename="' + name + '"',
      length: file.length,
    });
  }
  @Get('me/commissions')
  @RequireCapability('commissions:own')
  @Header('Cache-Control', 'no-store')
  own(@Query() query: unknown, @Req() request: AuthRequest) {
    return this.commissions.own(
      readPeriod(query, true),
      authenticatedSession(request).user.id,
    );
  }
}
