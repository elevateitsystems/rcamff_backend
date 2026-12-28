import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AiModule } from '../../ai/ai.module';
import {
  AttemptExpiryProcessor,
  AttemptExpiryScheduler,
} from './attempt-expiry.processor';
import { AttemptsService, EXAM_EXPIRY_QUEUE } from './attempts.service';
import { DraftsService } from './drafts.service';
import { PracticeController } from './practice.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [AiModule, BullModule.registerQueue({ name: EXAM_EXPIRY_QUEUE })],
  controllers: [PracticeController],
  providers: [
    DraftsService,
    ReportsService,
    AttemptsService,
    AttemptExpiryProcessor,
    AttemptExpiryScheduler,
  ],
  exports: [AttemptsService],
})
export class PracticeModule {}
