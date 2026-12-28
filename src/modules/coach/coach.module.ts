import { Module } from '@nestjs/common';
import { AiModule } from '../../ai/ai.module';
import { CoachController } from './coach.controller';
import { CoachService } from './coach.service';

/** AI Radiographic Coach (X1). */
@Module({
  imports: [AiModule],
  controllers: [CoachController],
  providers: [CoachService],
})
export class CoachModule {}
