import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  Query,
} from '@nestjs/common';
import { RequireCapability } from '../../auth/access';
import { authenticatedSession, type AuthRequest } from '../../auth/auth.guard';
import { body, checkoutId } from './checkout.dto';
import { abandonment, invalid, preview, reversal } from './reversal.dto';
import { ReversalService } from './reversal.service';
@Controller('sales')
@RequireCapability('checkout:reverse')
export class ReversalController {
  constructor(private readonly service: ReversalService) {}
  @Patch('refund-window')
  settings(@Body() input: unknown, @Req() request: AuthRequest) {
    const { days } = body(input, ['days']);
    if (typeof days !== 'number') invalid();
    return this.service.settings(days, authenticatedSession(request).user.id);
  }
  @Post(':id/abandon')
  @HttpCode(200)
  abandon(
    @Param('id') id: string,
    @Body() input: unknown,
    @Req() request: AuthRequest,
  ) {
    return this.service.abandon(
      checkoutId(id),
      abandonment(input),
      authenticatedSession(request).user.id,
    );
  }
  @Get(':id/reversals')
  @Header('Cache-Control', 'no-store')
  review(@Param('id') id: string) {
    return this.service.review(checkoutId(id));
  }
  @Get(':id/reversals/preview')
  @Header('Cache-Control', 'no-store')
  readPreview(@Param('id') id: string, @Query() query: unknown) {
    const { kind, selection } = body(query, ['kind', 'selection']);
    if (typeof selection !== 'string' || selection.length > 4000) invalid();
    let parsed: unknown;
    try {
      parsed = JSON.parse(selection);
    } catch {
      invalid();
    }
    if (!Array.isArray(parsed)) invalid();
    const lines = parsed.map((tuple: unknown) => {
      if (!Array.isArray(tuple) || tuple.length !== 3) invalid();
      const [lineId, quantity, disposition] = tuple as unknown[];
      return { lineId, quantity, disposition };
    });
    return this.service.review(checkoutId(id), preview({ kind, lines }));
  }
  @Post(':id/reversals/preview')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  preview(@Param('id') id: string, @Body() input: unknown) {
    return this.service.review(checkoutId(id), preview(input));
  }
  @Post(':id/reversals')
  post(
    @Param('id') id: string,
    @Body() input: unknown,
    @Req() request: AuthRequest,
  ) {
    return this.service.post(
      checkoutId(id),
      reversal(input),
      authenticatedSession(request).user.id,
    );
  }
  @Get(':id/reversals/:document/receipt')
  @Header('Cache-Control', 'no-store')
  receipt(@Param('id') id: string, @Param('document') document: string) {
    return this.service.receipt(checkoutId(id), checkoutId(document));
  }
}
