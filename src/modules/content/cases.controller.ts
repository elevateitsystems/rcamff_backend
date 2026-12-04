import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { ApiErrors, ApiSession } from '../../common/swagger/api-docs';
import type { AuthContext } from '../auth/auth.types';
import { CurrentAuth } from '../auth/decorators/auth.decorators';
import { CasesService } from './cases.service';
import {
  AttributionDto,
  CaseListResponse,
  GoldStandardResponse,
  StudentCaseDto,
} from './dto/case.dto';

class MembersResponse {
  @ApiProperty({ type: [AttributionDto] }) members!: AttributionDto[];
}

@ApiTags('Cases')
@ApiSession()
@Controller()
export class CasesController {
  constructor(private readonly cases: CasesService) {}

  @ApiOperation({
    summary: 'C1 · Published cases (student-safe)',
    description:
      'Never includes pathology, Gold Standard, rubric, accepted terminology or why-it-matters. ' +
      '`coachHints` are only included for cases the user can open. Locked premium cases are still listed (preview allowed).',
  })
  @ApiOkResponse({ type: CaseListResponse })
  @Get('cases')
  async list(@CurrentAuth() auth: AuthContext) {
    return { cases: await this.cases.list(auth) };
  }

  @ApiOperation({
    summary: 'C2 · One published case (student-safe, with attribution)',
  })
  @ApiOkResponse({ type: StudentCaseDto })
  @ApiErrors(404)
  @Get('cases/:id')
  get(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.cases.get(auth, id);
  }

  @ApiOperation({
    summary:
      'C3 · Gold Standard — only after you have submitted a report for this case',
  })
  @ApiOkResponse({ type: GoldStandardResponse })
  @ApiErrors(404)
  @Get('cases/:id/gold-standard')
  goldStandard(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.cases.goldStandard(auth, id);
  }

  @ApiOperation({ summary: 'C4 · Public attribution for faculty members' })
  @ApiQuery({
    name: 'ids',
    example: 'fac-samantha-reyes,fac-michael-carter',
    description: 'Comma-separated member ids (max 50)',
  })
  @ApiOkResponse({ type: MembersResponse })
  @Get('members/public')
  async members(@Query('ids') ids?: string) {
    const list = (typeof ids === 'string' ? ids : '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return { members: await this.cases.publicMembers(list) };
  }
}
