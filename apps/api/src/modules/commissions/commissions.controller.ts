import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  Req,
  Header,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { readPeriod, readRule } from './commissions.dto';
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
    return this.commissions.report(readPeriod(query));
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
