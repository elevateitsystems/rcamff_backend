import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { SavedKind } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { ApiErrors, ApiSession } from '../../common/swagger/api-docs';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/auth.decorators';
import {
  LearningStateResponse,
  RecordLearningDto,
  SavedResponse,
} from './dto/learning.dto';
import { LearningService } from './learning.service';

const kindPipe = new ParseEnumPipe(SavedKind, {
  errorHttpStatusCode: HttpStatus.NOT_FOUND,
});

@ApiTags('Learning')
@ApiSession()
@Controller('me')
export class LearningController {
  constructor(private readonly learning: LearningService) {}

  @ApiOperation({
    summary: 'U4 · Saved articles/terms and recent learning activity',
  })
  @ApiOkResponse({ type: LearningStateResponse })
  @Get('learning')
  state(@CurrentAuth() auth: AuthContext) {
    return this.learning.state(auth.userId);
  }

  @ApiOperation({ summary: 'U5 · Save an article or glossary term' })
  @ApiParam({ name: 'kind', enum: SavedKind })
  @ApiParam({ name: 'ref', description: 'Article or glossary slug' })
  @ApiOkResponse({ type: SavedResponse })
  @ApiErrors(404)
  @Put('saved/:kind/:ref')
  save(
    @CurrentAuth() auth: AuthContext,
    @Param('kind', kindPipe) kind: SavedKind,
    @Param('ref') ref: string,
  ) {
    return this.learning.setSaved(auth.userId, kind, ref, true);
  }

  @ApiOperation({ summary: 'U5 · Unsave an article or glossary term' })
  @ApiParam({ name: 'kind', enum: SavedKind })
  @ApiOkResponse({ type: SavedResponse })
  @Delete('saved/:kind/:ref')
  unsave(
    @CurrentAuth() auth: AuthContext,
    @Param('kind', kindPipe) kind: SavedKind,
    @Param('ref') ref: string,
  ) {
    return this.learning.setSaved(auth.userId, kind, ref, false);
  }

  @ApiOperation({ summary: 'U6 · Record that a resource was opened' })
  @ApiNoContentResponse()
  @ApiErrors(400)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  @Post('learning-events')
  async record(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: RecordLearningDto,
  ) {
    await this.learning.record(auth.userId, dto);
  }
}
