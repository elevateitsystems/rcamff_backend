import { Module } from '@nestjs/common';
import { CasesController } from './cases.controller';
import { CasesService } from './cases.service';
import { PublicContentController } from './public-content.controller';
import { PublicContentService } from './public-content.service';

@Module({
  controllers: [CasesController, PublicContentController],
  providers: [CasesService, PublicContentService],
})
export class ContentModule {}
