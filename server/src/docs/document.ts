import { OpenApiGeneratorV31, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import {
  COMPANY_ID_HEADER,
  errorResponseSchema,
  USER_ID_HEADER,
  type ErrorResponse,
} from '@loopline/shared';
import { z } from 'zod';
import { STATUS_BY_CODE } from '../middleware/error-handler.ts';
import type { ErrorDoc } from './errors.ts';
import { START_HERE } from './start-here.ts';

export const TAGS = {
  'Sign up': 'Creating an account, with a code by email.',
  'Sign in': 'Signing in. A new device needs a code by email.',
  Session: 'Who is signed in now, and signing out.',
  Password: 'Resetting a forgotten password, and changing one.',
  Profile: 'The name and the specialties of the signed-in person.',
  Companies: 'Creating a company, and reading the current one.',
  Members: 'The people of a company.',
  Invitations: 'Inviting people to a company, and answering an invitation.',
  Health: 'For the people who run the server. Not for the app.',
};

export type AnswerDoc = {
  status: number;
  /** Continues "200: ", for example "the code was sent". */
  title: string;
  text: string;
  schema: z.ZodType;
  /** By name. Each one has to pass the schema: the test checks it. */
  examples: Record<string, unknown>;
};

/** What a developer reads about one route. Every route has one: `docs.test.ts` checks it. */
export type RouteDoc = {
  method: 'get' | 'post' | 'put';
  /** As in the code, for example `/api/received-invitations/:id/accept`. */
  path: `/${string}`;
  /** One text field for each `:name` in the path. */
  params?: z.ZodObject;
  tag: keyof typeof TAGS;
  summary: string;
  /** What it does and when to call it. */
  description: string;
  /** Decides which of the two headers the page shows. */
  access: 'anyone' | 'signed-in' | 'company';
  /** Which cookies it needs, sets and removes. */
  cookies: string;
  /** Its example is made from the examples of its fields. */
  body?: z.ZodObject;
  answers: AnswerDoc[];
  errors: ErrorDoc[];
  /** What to call after it. */
  next: string;
};

/** The part of a JSON Schema that we read. */
type JsonSchema = {
  type?: string | string[];
  description?: string;
  example?: unknown;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  oneOf?: JsonSchema[];
  anyOf?: JsonSchema[];
} & Partial<Record<(typeof RULES)[number], unknown>>;

const RULES = ['format', 'pattern', 'minLength', 'maxLength'] as const;

/** Written by Zod itself. 'output' is the side of a pipe that holds the rules of our emails. */
function zodRules(schema: z.ZodType): JsonSchema {
  return z.toJSONSchema(schema, { io: 'output' }) as JsonSchema;
}

/**
 * zod-to-openapi 9.3.0 forgets the rules after `.pipe()`, as in our emails, and writes the flags of
 * a regular expression into the pattern, as in our names. Zod writes both correctly.
 */
function correctRules(generated: JsonSchema, correct: JsonSchema): void {
  for (const rule of RULES) {
    // Zod's pattern for an email is long, and says no more than the format.
    const wanted = rule !== 'pattern' || correct.format === undefined;
    if (correct[rule] !== undefined && wanted) generated[rule] = correct[rule];
  }
  for (const [name, property] of Object.entries(generated.properties ?? {})) {
    const same = correct.properties?.[name];
    if (same) correctRules(property, same);
  }
  if (generated.items && correct.items) correctRules(generated.items, correct.items);
}

type Row = { path: string; description: string; required: boolean; example: unknown };

/** All fields, also the inner ones: `user.id`. */
function fieldRows(schema: JsonSchema, prefix = ''): Row[] {
  const rows = new Map<string, Row>();
  // Another answer for each value of a field, as when signing in. A field may be in only some.
  const variants = schema.oneOf ?? schema.anyOf ?? [schema];
  for (const variant of variants) {
    for (const [name, field] of Object.entries(variant.properties ?? {})) {
      const path = prefix + name;
      const known = rows.get(path);
      const required =
        (variant.required?.includes(name) ?? false) &&
        variants.every((one) => one.properties?.[name] !== undefined);
      const description = [known?.description, field.description].filter(Boolean).join(' ');
      // The variants are told apart by one field, and its first example is enough.
      const example = known ? known.example : field.example;
      if (field.properties === undefined) rows.set(path, { path, description, required, example });
      for (const inner of fieldRows(field, `${path}.`)) {
        rows.set(inner.path, { ...inner, required: inner.required && required });
      }
      // A list of objects: `invitations[].id`.
      for (const inner of field.items ? fieldRows(field.items, `${path}[].`) : []) {
        rows.set(inner.path, inner);
      }
    }
  }
  return [...rows.values()];
}

export function fieldsOf(schema: z.ZodType): Row[] {
  return fieldRows(zodRules(schema));
}

/** The example of a request, from the examples of its fields. */
export function bodyExample(body: z.ZodObject): Record<string, unknown> {
  return Object.fromEntries(fieldsOf(body).map(({ path, example }) => [path, example]));
}

export function errorExample(error: ErrorDoc): ErrorResponse {
  const { code, fields, retryAfterSeconds, invitedEmail, company } = error;
  const requestId = '7b0c3f0e-4a55-4f3f-9a59-0c1c7c1f2a11';
  return {
    error: {
      code,
      requestId,
      ...(fields && { fields }),
      ...(retryAfterSeconds !== undefined && { retryAfterSeconds }),
      ...(invitedEmail !== undefined && { invitedEmail }),
      ...(company && { company }),
    },
  };
}

export function statusOf({ code, status }: ErrorDoc): number {
  return status ?? STATUS_BY_CODE[code];
}

/** A line inside a text would end the row of a table, and `|` its cell. */
const cell = (text: string) => text.replaceAll('\n', ' ').replaceAll('|', '\\|');

function table(head: string[], rows: string[][]): string {
  return [head, head.map(() => '---'), ...rows]
    .map((row) => `| ${row.map(cell).join(' | ')} |`)
    .join('\n');
}

const json = (value: unknown) => `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``;

const ACCESS: Record<RouteDoc['access'], string> = {
  anyone: 'anybody. Nobody has to be signed in.',
  'signed-in': 'a signed-in person.',
  company: `a signed-in person who is in the company of \`${COMPANY_ID_HEADER}\`.`,
};

/** Everything about a route as one text, in the order in which a developer needs it. */
function routeText(doc: RouteDoc): string {
  const parts = [doc.description, `**Who can call it:** ${ACCESS[doc.access]}`];
  parts.push(`**Cookies:** ${doc.cookies}`);

  if (doc.params) {
    const rows = fieldsOf(doc.params).map(({ path, description, example }) => [
      `\`${path}\``,
      description,
      `\`${String(example)}\``,
    ]);
    parts.push('### In the address', table(['Part', 'Meaning', 'Example'], rows));
  }

  if (doc.body) {
    const rows = fieldsOf(doc.body).map(({ path, description, required, example }) => [
      `\`${path}\``,
      `${required ? 'Required' : 'Optional'}. ${description}`,
      `\`${typeof example === 'string' ? example : JSON.stringify(example)}\``,
    ]);
    parts.push('### What to send', table(['Field', 'Rules', 'Example'], rows));
  }

  for (const { status, title, text, schema, examples } of doc.answers) {
    parts.push(`### ${String(status)}: ${title}`, text);
    for (const [name, example] of Object.entries(examples)) {
      if (Object.keys(examples).length > 1) parts.push(`${name}:`);
      parts.push(json(example));
    }
    const rows = fieldsOf(schema).map(({ path, description, required }) => [
      `\`${path}\``,
      required ? description : `Not in every answer. ${description}`,
    ]);
    if (rows.length > 0) parts.push(table(['Field', 'Meaning'], rows));
  }

  if (doc.errors.length > 0) {
    const rows = doc.errors.map((error) => [
      `\`${error.code}\` ${String(statusOf(error))}`,
      error.why,
      error.todo,
    ]);
    parts.push('### Errors', table(['Error', 'Why', 'What the app should do'], rows));
  }
  parts.push('### Next', doc.next);
  return parts.join('\n\n');
}

function headersOf(access: RouteDoc['access']): z.ZodObject | undefined {
  if (access === 'anyone') return undefined;
  // No examples: "Try it out" would fill them in, and an invented id only gives an error.
  const user = z.uuid().optional().meta({
    description:
      'The `user.id` that this screen was opened for. If somebody else is signed in now, the answer is `USER_CHANGED`. "Try it out" also works without it.',
  });
  const company = z.uuid().meta({
    description:
      'The company to work in. For "Try it out", copy `user.companyId` from `GET /api/auth/me`.',
  });
  return access === 'company'
    ? z.object({ [USER_ID_HEADER]: user, [COMPANY_ID_HEADER]: company })
    : z.object({ [USER_ID_HEADER]: user });
}

/** The answers and errors of a route, by status. One status can have more than one error. */
function responsesOf(doc: RouteDoc) {
  const errors = Map.groupBy(doc.errors, statusOf);
  return Object.fromEntries([
    ...doc.answers.map(({ status, title, schema, examples }) => [
      status,
      {
        description: `Status ${String(status)}: ${title}.`,
        content: {
          'application/json': {
            schema,
            examples: Object.fromEntries(
              Object.entries(examples).map(([name, value]) => [name, { value }]),
            ),
          },
        },
      },
    ]),
    ...[...errors].map(([status, sameStatus]) => [
      status,
      {
        description: sameStatus.map(({ code, why }) => `\`${code}\`: ${why}`).join('\n\n'),
        content: {
          'application/json': {
            schema: errorResponseSchema,
            examples: Object.fromEntries(
              sameStatus.map((error) => [error.code, { value: errorExample(error) }]),
            ),
          },
        },
      },
    ]),
  ]) as Parameters<OpenAPIRegistry['registerPath']>[0]['responses'];
}

/** Express writes `:id`, and OpenAPI `{id}`. */
const openApiPath = (path: string) => path.replaceAll(/:(\w+)/g, '{$1}');

/** The whole API as an OpenAPI 3.1 document. */
export function buildDocument(docs: readonly RouteDoc[]) {
  const registry = new OpenAPIRegistry();
  for (const doc of docs) {
    const headers = headersOf(doc.access);
    registry.registerPath({
      method: doc.method,
      path: openApiPath(doc.path),
      tags: [doc.tag],
      summary: doc.summary,
      description: routeText(doc),
      request: {
        ...(headers && { headers }),
        ...(doc.params && { params: doc.params }),
        ...(doc.body && {
          body: {
            required: true,
            content: { 'application/json': { schema: doc.body, example: bodyExample(doc.body) } },
          },
        }),
      },
      responses: responsesOf(doc),
    });
  }

  const document = new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: { title: 'Loopline API', version: '1.0.0', description: START_HERE },
    tags: Object.entries(TAGS).map(([name, description]) => ({ name, description })),
    // The address of the page itself, so that "Try it out" is no request from another site.
    servers: [{ url: '/' }],
  });

  for (const { method, path, body } of docs) {
    if (body === undefined) continue;
    const requestBody = document.paths?.[openApiPath(path)]?.[method]?.requestBody;
    if (requestBody === undefined || !('content' in requestBody)) continue;
    const generated = requestBody.content['application/json']?.schema;
    if (generated) correctRules(generated, zodRules(body));
  }
  return document;
}
