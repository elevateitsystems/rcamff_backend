import { ValidationError, ValidationPipe } from '@nestjs/common';
import { AppException, FieldErrors } from './app.exception';

/** Flattens nested class-validator errors into `{ "patient.age": "message" }`. */
function collect(
  errors: ValidationError[],
  parent = '',
  out: FieldErrors = {},
): FieldErrors {
  for (const e of errors) {
    const path = parent ? `${parent}.${e.property}` : e.property;
    const first = e.constraints ? Object.values(e.constraints)[0] : undefined;
    if (first && !out[path]) out[path] = first;
    if (e.children?.length) collect(e.children, path, out);
  }
  return out;
}

/**
 * Global validation:
 * - whitelist + forbidNonWhitelisted: unknown fields are rejected (mass-assignment protection)
 * - transform: payloads become DTO instances with proper types
 */
export function createValidationPipe() {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    stopAtFirstError: true,
    validationError: { target: false, value: false },
    exceptionFactory: (errors) => {
      const fields = collect(errors);
      const first = Object.values(fields)[0];
      return AppException.badRequest(
        first ?? 'Please check the highlighted fields.',
        fields,
      );
    },
  });
}
