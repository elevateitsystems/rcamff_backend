import { Controller, Get, Header } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators/auth.decorators';
import { PricingResponse } from './dto/pricing.dto';
import { PricingService } from './pricing.service';

@ApiTags('Pricing')
@Controller('pricing')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @ApiOperation({
    summary: 'P1 · Plans and products (current admin-edited prices, AUD)',
  })
  @ApiOkResponse({ type: PricingResponse })
  @Public()
  @Header('Cache-Control', 'public, max-age=30')
  @Get()
  get(): Promise<PricingResponse> {
    return this.pricing.get();
  }
}
