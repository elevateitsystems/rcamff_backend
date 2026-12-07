import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ContentStatus } from '@prisma/client';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../../common/validation/transforms';
import { AdminCaseDto } from '../../content/dto/case.dto';
import {
  AdminGlossaryTermDto,
  AdminKbArticleDto,
  AdminTestimonialDto,
  AdminToolkitResourceDto,
} from '../../content/dto/learning-content.dto';

/** M1 filters (all optional). */
export class AdminListQuery {
  @ApiPropertyOptional({ enum: ContentStatus })
  @IsOptional()
  @IsIn(Object.values(ContentStatus))
  status?: ContentStatus;

  /** Case-insensitive search in the title / term / quote. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(120)
  q?: string;
}

/** M5 body. */
export class SetStatusDto {
  @ApiProperty({ enum: ContentStatus })
  @IsIn(Object.values(ContentStatus), {
    message: 'Status must be published or draft.',
  })
  status!: ContentStatus;
}

export class AdminCaseList {
  @ApiProperty({ type: [AdminCaseDto] }) cases!: AdminCaseDto[];
}
export class AdminArticleList {
  @ApiProperty({ type: [AdminKbArticleDto] }) articles!: AdminKbArticleDto[];
}
export class AdminGlossaryList {
  @ApiProperty({ type: [AdminGlossaryTermDto] }) terms!: AdminGlossaryTermDto[];
}
export class AdminToolkitList {
  @ApiProperty({ type: [AdminToolkitResourceDto] })
  resources!: AdminToolkitResourceDto[];
}
export class AdminTestimonialList {
  @ApiProperty({ type: [AdminTestimonialDto] })
  testimonials!: AdminTestimonialDto[];
}

class Counts {
  total!: number;
  published!: number;
}
class TestimonialCounts extends Counts {
  /** Drafts waiting for review. */
  pending!: number;
}
class MemberCounts {
  total!: number;
  suspended!: number;
  students!: number;
  admins!: number;
}
class FacultyCounts {
  total!: number;
  active!: number;
}
class RevenueCounts {
  /** Paid minus refunded, AUD. */
  totalAud!: number;
  last30DaysAud!: number;
  paidPayments!: number;
}

/** AD1. */
export class AdminDashboardResponse {
  cases!: Counts;
  articles!: Counts;
  glossary!: Counts;
  toolkit!: Counts;
  testimonials!: TestimonialCounts;
  members!: MemberCounts;
  faculty!: FacultyCounts;
  revenue!: RevenueCounts;
}
