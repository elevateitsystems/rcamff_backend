import { Module } from '@nestjs/common';
import { AiProvider } from './ai.provider';
import { AiService } from './ai.service';
import { MarkingService } from './marking.service';

/** AI provider, call log and report marking. The coach (modules/coach) uses the same provider. */
@Module({
  providers: [AiProvider, AiService, MarkingService],
  exports: [AiProvider, AiService, MarkingService],
})
export class AiModule {}
