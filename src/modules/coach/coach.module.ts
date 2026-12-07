import { Module } from '@nestjs/common';
import { CoachController } from './coach.controller';
import { CoachService } from './coach.service';
import { OpenAiService } from './openai.service';

/** AI Radiographic Coach (X1). */
@Module({
  controllers: [CoachController],
  providers: [CoachService, OpenAiService],
})
export class CoachModule {}
