import { applyDecorators, HttpStatus } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiProperty,
  ApiPropertyOptional,
  ApiResponse,
} from '@nestjs/swagger';
import { ErrorCode } from '../errors/error-codes';

class ApiErrorBody {
  @ApiProperty({ enum: Object.values(ErrorCode), example: 'VALIDATION_ERROR' })
  code!: string;

  @ApiProperty({ example: 'Please check the highlighted fields.' })
  message!: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
    example: { email: 'Enter a valid email address.' },
    description: 'Per-field messages (validation errors only)',
  })
  fields?: Record<string, string>;
}

/** Every error response: `{ "error": { code, message, fields? } }`. */
export class ApiErrorResponse {
  @ApiProperty({ type: ApiErrorBody })
  error!: ApiErrorBody;
}

export class OkResponse {
  @ApiProperty({ example: true })
  ok!: boolean;
}

const DESCRIPTIONS: Record<number, string> = {
  400: 'Validation failed (`VALIDATION_ERROR`) — see `error.fields`',
  401: 'No valid session (`UNAUTHENTICATED`)',
  403: 'Not allowed (`FORBIDDEN`, `ACCOUNT_SUSPENDED`, `CASE_LOCKED`)',
  404: 'Not found (`NOT_FOUND`)',
  409: 'Conflict (`CONFLICT` or a specific code)',
  413: 'Body or file too large (`PAYLOAD_TOO_LARGE`)',
  422: 'Business rule blocked the action (specific code)',
  429: 'Rate limited (`RATE_LIMITED`)',
  503: 'Dependency not configured / unavailable',
};

/** Documents the error responses an endpoint can return (all share ApiErrorResponse). */
export function ApiErrors(...statuses: number[]) {
  return applyDecorators(
    ...statuses.map((status) =>
      ApiResponse({
        status,
        description: DESCRIPTIONS[status] ?? HttpStatus[status],
        type: ApiErrorResponse,
      }),
    ),
  );
}

/** Signed-in endpoint: bearer access token + the standard 401/403/429 responses. */
export function ApiSession(...extraStatuses: number[]) {
  return applyDecorators(
    ApiBearerAuth(),
    ApiErrors(401, 403, 429, ...extraStatuses),
  );
}

/** Admin endpoint. */
export function ApiAdmin(...extraStatuses: number[]) {
  return ApiSession(...extraStatuses);
}
