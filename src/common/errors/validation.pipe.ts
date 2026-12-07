import { ValidationError, ValidationPipe } from '@nestjs/common';
import { AppException, FieldErrors } from './app.exception';

/** "studyYear" → "Study year", "patient.age" → "Age", "views.0" → "Item 1". */
export function fieldLabel(path: string): string {
  const last = path.split('.').pop() ?? path;
  if (/^\d+$/.test(last)) return `Item ${Number(last) + 1}`;
  const words = last
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

type Rule = [RegExp, (m: RegExpMatchArray) => string];
const plural = (n: string, word: string) =>
  `${n} ${word}${n === '1' ? '' : 's'}`;

/** class-validator default wording (after the property name) → plain English. */
const RULES: Rule[] = [
  [/^should not be empty$/, () => 'is required'],
  [/^should not be null or undefined$/, () => 'is required'],
  [/^must be a string$/, () => 'must be text'],
  [/^must be a boolean value$/, () => 'must be true or false'],
  [/^must be an integer number$/, () => 'must be a whole number'],
  [
    /^must be a number conforming to the specified constraints$/,
    () => 'must be a number',
  ],
  [/^must be an array$/, () => 'must be a list'],
  [/^must be (?:an object|either object or array)$/, () => 'must be an object'],
  [
    /^must be (?:a valid ISO 8601 date string|a Date instance)$/,
    () => 'must be a valid date',
  ],
  [/^must be an email$/, () => 'must be a valid email address'],
  [/^must be a URL address$/, () => 'must be a valid URL'],
  [/^must be a UUID$/, () => 'must be a valid ID'],
  [/^must match .+ regular expression$/, () => 'has an invalid format'],
  [
    /^must be longer than or equal to (\d+) and shorter than or equal to (\d+) characters$/,
    (m) => `must be between ${m[1]} and ${m[2]} characters`,
  ],
  [
    /^must be shorter than or equal to (\d+) characters$/,
    (m) => `must be at most ${plural(m[1], 'character')}`,
  ],
  [
    /^must be longer than or equal to (\d+) characters$/,
    (m) => `must be at least ${plural(m[1], 'character')}`,
  ],
  [/^must not be less than (-?[\d.]+)$/, (m) => `must be at least ${m[1]}`],
  [/^must not be greater than (-?[\d.]+)$/, (m) => `must be at most ${m[1]}`],
  [/^must be a positive number$/, () => 'must be greater than 0'],
  [
    /^must contain at least (\d+) elements?$/,
    (m) => `must have at least ${plural(m[1], 'item')}`,
  ],
  [
    /^must contain no more than (\d+) elements?$/,
    (m) => `can have at most ${plural(m[1], 'item')}`,
  ],
  [
    /^must be one of the following values: (.+)$/,
    (m) => `must be one of: ${m[1]}`,
  ],
  [/^must be equal to (.+)$/, (m) => `must be ${m[1]}`],
  [/^should not be equal to (.+)$/, (m) => `cannot be ${m[1]}`],
  [/^must not contain duplicate values$/, () => 'cannot contain duplicates'],
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * class-validator's built-in messages ("name must be shorter than or equal to 120 characters",
 * "property admin should not exist") are written for developers. Rewrite them as plain sentences.
 * Messages a DTO sets itself are already user-facing and are returned unchanged.
 */
export function friendlyMessage(
  path: string,
  property: string,
  message: string,
): string {
  if (message === `property ${property} should not exist`)
    return `"${property}" is not an allowed field.`;
  if (message.startsWith('an unknown value was passed'))
    return 'The request body is missing or not valid.';

  const label = fieldLabel(path);
  const p = escape(property);
  const each = new RegExp(`^each value in (?:nested property )?${p} `);
  const own = new RegExp(`^(?:nested property )?${p} `);

  let subject: string;
  let rest: string;
  if (each.test(message)) {
    subject = `Each item in ${label.toLowerCase()}`;
    rest = message.replace(each, '');
  } else if (own.test(message)) {
    subject = label;
    rest = message.replace(own, '');
  } else {
    return message; // custom message from the DTO
  }

  for (const [re, fn] of RULES) {
    const m = rest.match(re);
    if (m) return `${subject} ${fn(m)}.`;
  }
  return `${subject} ${rest.replace(/\.$/, '')}.`;
}

/** A missing value usually fails several rules; "unknown field" or "is required" is the one to show. */
const PRIORITY = ['whitelistValidation', 'isDefined', 'isNotEmpty'];

function pick(constraints: Record<string, string>): string | undefined {
  for (const key of PRIORITY) if (constraints[key]) return constraints[key];
  return Object.values(constraints)[0];
}

/** Flattens nested class-validator errors into `{ "patient.age": "message" }`. */
function collect(
  errors: ValidationError[],
  parent = '',
  out: FieldErrors = {},
): FieldErrors {
  for (const e of errors) {
    const path = parent ? `${parent}.${e.property}` : e.property;
    const first = e.constraints ? pick(e.constraints) : undefined;
    if (first && !out[path])
      out[path] = friendlyMessage(path, e.property, first);
    if (e.children?.length) collect(e.children, path, out);
  }
  return out;
}

/**
 * Global validation:
 * - whitelist + forbidNonWhitelisted: unknown fields are rejected (mass-assignment protection)
 * - transform: payloads become DTO instances with proper types
 * - every rule runs, so the most useful message per field can be chosen
 */
export function createValidationPipe() {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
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
