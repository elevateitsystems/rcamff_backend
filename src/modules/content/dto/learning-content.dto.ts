import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { ContentStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Trim } from '../../../common/validation/transforms';
import {
  EXAM_RELEVANCE,
  GLOSSARY_CATEGORIES,
  GLOSSARY_REGIONS,
  KB_REGIONS,
  KNOWLEDGE_TYPES,
  PDF_STATUSES,
  SLUG_PATTERN,
  TOOLKIT_CATEGORIES,
} from '../content.constants';
import { MEDIA_URL, OptionalMedia } from './case.dto';

const apply =
  (...decorators: PropertyDecorator[]) =>
  (target: object, key: string) =>
    decorators.forEach((d) => d(target, key));
const optText = (max: number) =>
  apply(IsOptional(), IsString(), MaxLength(max));
const list = (maxItems: number, maxLen: number) =>
  apply(
    IsOptional(),
    IsArray(),
    ArrayMaxSize(maxItems),
    IsString({ each: true }),
    MaxLength(maxLen, { each: true }),
  );
const slugId = () =>
  apply(
    IsOptional(),
    IsString(),
    MaxLength(80),
    Matches(SLUG_PATTERN, {
      message: 'Use lowercase letters, numbers and dashes.',
    }),
  );
const statusField = () =>
  apply(IsOptional(), IsIn(Object.values(ContentStatus)));

// ───────────────────────── Knowledge Base ─────────────────────────

export class KbCausesDto {
  @optText(2000) intro: string = '';
  @list(30, 500) points: string[] = [];
}
export class KbRegionInfoDto {
  @IsString() @MaxLength(80) region!: string;
  @list(30, 500) points: string[] = [];
}
export class KbComparisonRowDto {
  @IsString() @MaxLength(200) feature!: string;
  @IsString() @MaxLength(500) left!: string;
  @IsString() @MaxLength(500) right!: string;
}
export class KbComparisonDto {
  @IsString() @MaxLength(200) title!: string;
  @IsString() @MaxLength(80) leftLabel!: string;
  @IsString() @MaxLength(80) rightLabel!: string;
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => KbComparisonRowDto)
  rows!: KbComparisonRowDto[];
}
export class KbStepDto {
  @IsString() @MaxLength(200) title!: string;
  @IsString() @MaxLength(2000) detail!: string;
}
export class KbExampleDto {
  @IsString() @MaxLength(200) label!: string;
  @IsString() @MaxLength(2000) text!: string;
}
export class KbReferenceDto {
  @IsString() @MaxLength(300) title!: string;
  @optText(200) author?: string;
  @optText(20) year?: string;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(/^https?:\/\//, {
    message: 'Reference URLs must start with http:// or https://.',
  })
  url?: string;
  /** Placeholder reference (shown with an "example" label). */
  @IsOptional() @IsBoolean() example?: boolean;
}
export class KbSectionDto {
  @IsString() @MaxLength(200) title!: string;
  @IsString() @MaxLength(3000) description!: string;
  @IsString() @MaxLength(2000) example!: string;
  @IsString() @MaxLength(1000) takeaway!: string;
}
/** Internal metadata for the future AI Coach / Examiner. Admin only — never sent to students. */
export class KbAiDto {
  @optText(3000) teachingFocus: string = '';
  @optText(3000) feedbackTemplate: string = '';
  @optText(3000) reviewNotes: string = '';
}

const nested = <T>(cls: () => new () => T, isArray = false) =>
  isArray
    ? apply(
        IsOptional(),
        IsArray(),
        ArrayMaxSize(30),
        ValidateNested({ each: true }),
        Type(cls),
      )
    : apply(IsOptional(), ValidateNested(), Type(cls));

export class KbArticleInputDto {
  /** Permanent KB ID — unique and immutable after creation. @example KB-AGE-012 */
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'KB ID is required.' })
  @MaxLength(30)
  @Matches(/^[A-Za-z0-9-]+$/, {
    message: 'KB ID may only contain letters, numbers and dashes.',
  })
  kbId!: string;

  /** URL slug. Generated from the title when omitted. @example age-related-alignment-changes */
  @slugId() slug?: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Title is required.' })
  @MaxLength(200)
  title!: string;
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Card title is required.' })
  @MaxLength(200)
  cardTitle!: string;
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Category is required.' })
  @MaxLength(80)
  category!: string;
  @optText(80) subcategory: string = '';

  @ApiProperty({ enum: KB_REGIONS }) @IsIn(KB_REGIONS) region!: string;
  @ApiProperty({ enum: KNOWLEDGE_TYPES })
  @IsIn(KNOWLEDGE_TYPES)
  knowledgeType!: string;
  @ApiProperty({ enum: EXAM_RELEVANCE })
  @IsIn(EXAM_RELEVANCE)
  examRelevance!: string;

  /** Card text. */
  @IsString()
  @IsNotEmpty({ message: 'Summary is required.' })
  @MaxLength(1000)
  summary!: string;
  /** Introduction under the title. */
  @IsString()
  @IsNotEmpty({ message: 'Description is required.' })
  @MaxLength(3000)
  description!: string;
  /** @example 6 min read */
  @optText(30) readTime: string = '';
  @OptionalMedia()
  image: string = '';
  @optText(300) imageAlt: string = '';
  @list(50, 80) keywords: string[] = [];
  @list(50, 120) keyTerms: string[] = [];

  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one learning objective.' })
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  learningObjective!: string[];

  @IsString()
  @IsNotEmpty({ message: 'Core concept is required.' })
  @MaxLength(5000)
  coreConcept!: string;

  @optText(3000) definition?: string;
  @nested(() => KbCausesDto) causes?: KbCausesDto;
  @list(30, 500) normalAppearance?: string[];
  @nested(() => KbRegionInfoDto, true) regionInfo?: KbRegionInfoDto[];
  @nested(() => KbComparisonDto) comparison?: KbComparisonDto;
  @nested(() => KbStepDto, true) assessment?: KbStepDto[];
  @nested(() => KbExampleDto, true) reportingExamples?: KbExampleDto[];
  @list(30, 500) commonErrors?: string[];
  @optText(2000) pearl?: string;
  @optText(3000) practice?: string;
  /** Legacy "Key Concepts". */
  @list(30, 500) keyPoints?: string[];
  /** Legacy concept cards. */
  @nested(() => KbSectionDto, true) sections?: KbSectionDto[];

  /** Case ids. */
  @list(30, 80) relatedCases: string[] = [];
  /** Article slugs. */
  @list(30, 80) relatedArticles: string[] = [];
  /** Glossary slugs. */
  @list(50, 80) relatedGlossary: string[] = [];
  @nested(() => KbReferenceDto, true) references: KbReferenceDto[] = [];

  @ApiPropertyOptional({ type: KbAiDto, description: 'Admin only' })
  @nested(() => KbAiDto)
  ai?: KbAiDto;

  /** Placeholder content flag (shows a "Demo content" badge). */
  @IsOptional() @IsBoolean() demo: boolean = false;

  @ApiPropertyOptional({ enum: ContentStatus, default: 'published' })
  @statusField()
  status?: ContentStatus;
}

export class AdminKbArticleDto extends KbArticleInputDto {
  declare slug: string;
  declare status: ContentStatus;
  updatedAt!: Date;
}

/** Published article as students and the public see it (no `ai`, no `status`). */
export class KbArticleDto extends OmitType(AdminKbArticleDto, [
  'ai',
  'status',
  'updatedAt',
] as const) {}

export class KbArticleListResponse {
  @ApiProperty({ type: [KbArticleDto] }) articles!: KbArticleDto[];
}

// ───────────────────────── Glossary ─────────────────────────

export class GlossaryTermInputDto {
  /** URL slug. Generated from the term when omitted. @example shentons-line */
  @slugId() slug?: string;

  /** Unique (case-insensitive). @example Shenton's Line */
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Term is required.' })
  @MaxLength(120)
  term!: string;

  @ApiProperty({ enum: GLOSSARY_CATEGORIES })
  @IsIn(GLOSSARY_CATEGORIES)
  category!: string;
  @ApiProperty({ enum: GLOSSARY_REGIONS })
  @IsIn(GLOSSARY_REGIONS)
  bodyRegion!: string;

  @IsString()
  @IsNotEmpty({ message: 'Definition is required.' })
  @MaxLength(3000)
  definition!: string;
  /** Newline-separated examples. */
  @optText(3000) reportingExample: string = '';
  @list(20, 200) preferredAlternatives: string[] = [];
  @list(20, 200) avoidUsing: string[] = [];
  /** Glossary slugs. */
  @list(30, 80) relatedTerms: string[] = [];
  @optText(2000) clinicalPearl: string = '';
  @list(30, 120) searchSynonyms: string[] = [];

  @ApiPropertyOptional({ enum: ContentStatus, default: 'published' })
  @statusField()
  status?: ContentStatus;
}

export class AdminGlossaryTermDto extends GlossaryTermInputDto {
  declare slug: string;
  declare status: ContentStatus;
  updatedAt!: Date;
}
export class GlossaryTermDto extends OmitType(AdminGlossaryTermDto, [
  'status',
  'updatedAt',
] as const) {}
export class GlossaryListResponse {
  @ApiProperty({ type: [GlossaryTermDto] }) terms!: GlossaryTermDto[];
}

// ───────────────────────── Toolkit ─────────────────────────

export class ToolkitResourceInputDto {
  /** Generated from the title when omitted. @example chest-reporting-checklist */
  @slugId() id?: string;

  /** Unique. @example Chest Reporting Checklist */
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Title is required.' })
  @MaxLength(160)
  title!: string;

  @ApiProperty({ enum: TOOLKIT_CATEGORIES })
  @IsIn(TOOLKIT_CATEGORIES)
  category!: string;

  /** Uploaded PDF URL or a site path. @example /toolkit/chest-reporting-checklist.pdf */
  @IsString()
  @IsNotEmpty({ message: 'PDF path is required.' })
  @MaxLength(500)
  @Matches(MEDIA_URL, { message: 'Use an uploaded file URL or a site path.' })
  pdf!: string;

  /** Download is only enabled when `ready`. */
  @ApiProperty({ enum: PDF_STATUSES }) @IsIn(PDF_STATUSES) pdfStatus!: string;

  @OptionalMedia()
  thumbnail: string = '';

  @ApiPropertyOptional({ enum: ContentStatus, default: 'published' })
  @statusField()
  status?: ContentStatus;
}

export class AdminToolkitResourceDto extends ToolkitResourceInputDto {
  declare id: string;
  declare status: ContentStatus;
  updatedAt!: Date;
}
export class ToolkitResourceDto extends OmitType(AdminToolkitResourceDto, [
  'status',
  'updatedAt',
] as const) {}
export class ToolkitListResponse {
  @ApiProperty({ type: [ToolkitResourceDto] }) resources!: ToolkitResourceDto[];
}

// ───────────────────────── Testimonials ─────────────────────────

export class TestimonialInputDto {
  @slugId() id?: string;
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Quote is required.' })
  @MaxLength(1000)
  quote!: string;
  /** First name and initial. @example Emily R. */
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Name is required.' })
  @MaxLength(80)
  name!: string;
  /** @example Bachelor of Radiography */
  @optText(120) course: string = '';
  @IsOptional()
  @IsInt()
  @Min(1, { message: 'Rating must be between 1 and 5.' })
  @Max(5, { message: 'Rating must be between 1 and 5.' })
  rating: number = 5;

  @ApiPropertyOptional({ enum: ContentStatus, default: 'draft' })
  @statusField()
  status?: ContentStatus;
}

export class AdminTestimonialDto extends TestimonialInputDto {
  declare id: string;
  declare status: ContentStatus;
  updatedAt!: Date;
}
export class TestimonialDto extends OmitType(AdminTestimonialDto, [
  'status',
  'updatedAt',
] as const) {}
export class TestimonialListResponse {
  @ApiProperty({ type: [TestimonialDto] }) testimonials!: TestimonialDto[];
}
