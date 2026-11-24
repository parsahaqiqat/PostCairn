import { z } from 'zod';
import { submissionInput } from './jobs.js';

const uuid = { type: 'string', format: 'uuid' };
const timestamp = { type: 'string', format: 'date-time' };
const text = { type: 'string' };
const integer = { type: 'integer', minimum: 0 };
const idParameter = { in: 'path', name: 'id', required: true, schema: uuid };
const content = (schema: object) => ({ 'application/json': { schema } });
const response = (description: string, schema: object) => ({ description, content: content(schema) });
const ref = (name: string) => ({ $ref: '#/components/schemas/' + name });
const data = (schema: object, requestId = false) => ({
  type: 'object', required: requestId ? ['data', 'request_id'] : ['data'], properties: { data: schema, request_id: text },
});
const error = (description: string) => response(description, ref('Error'));
const errors = { '401': error('API key missing, invalid, expired or revoked'), '403': error('Request outside the key policy'), '429': error('Rate or sending quota exceeded') };
const bearer = [{ PostCairnKey: [] }];
const { $schema: _schema, ...submission } = z.toJSONSchema(submissionInput, { io: 'input' });

export const openApi = {
  openapi: '3.1.0',
  info: { title: 'PostCairn Mail API', version: '1.1.0', description: 'Submit mail, inspect your jobs, and check quotas with an installation-issued API key.' },
  servers: [{ url: '/api/v1' }],
  paths: {
    '/messages': { post: { operationId: 'submitMessage', security: bearer, summary: 'Accept a mail job',
      description: 'The response records a durable submission. The submitted state indicates handoff to the mail engine. Up to 50 total recipients and 256 KiB of JSON are accepted.',
      parameters: [{ name: 'Idempotency-Key', in: 'header', required: true, schema: { type: 'string', minLength: 8, maxLength: 128, pattern: '^[\\w.:-]+$' } }],
      requestBody: { required: true, content: content(ref('Submission')) },
      responses: { '202': response('Job accepted or original job returned on replay', data(ref('Job'), true)), ...errors,
        '400': error('Invalid payload or idempotency key'), '409': error('Key already identifies different content'),
        '413': error('Payload is too large'), '422': error('Delivery policy denies the recipients'), '503': error('Mail service unavailable') },
    } },
    '/messages/{id}': { get: { operationId: 'getMessageJob', summary: 'Read your own job', security: bearer, parameters: [idParameter],
      responses: { '200': response('Current job state', data(ref('Job'), true)), ...errors, '404': error('Job unavailable') },
    } },
    '/messages/{id}/cancel': { post: { operationId: 'cancelMessageJob', summary: 'Cancel a job before handoff', security: bearer, parameters: [idParameter],
      responses: { '200': response('Job cancelled', data({ type: 'object', required: ['id', 'status'], properties: { id: uuid, status: { const: 'cancelled' } } })),
        ...errors, '409': error('Job is unavailable or already being processed') },
    } },
    '/me/key': { get: { operationId: 'getKey', summary: 'Read key metadata', security: bearer,
      responses: { '200': response('Key metadata', data({ type: 'object', required: ['id', 'label', 'sender', 'expires_at', 'scopes'],
        properties: { id: uuid, label: text, sender: { type: 'string', format: 'email' }, expires_at: timestamp, scopes: { type: 'array', items: text } } })), ...errors },
    } },
    '/limits': { get: { operationId: 'getLimits', summary: 'Read sending quotas and usage', security: bearer,
      responses: { '200': response('Quotas and current buckets', data({ type: 'object', required: ['minute', 'day', 'usage'],
        properties: { minute: integer, day: integer, usage: { type: 'object', additionalProperties: integer } } })), ...errors },
    } },
  },
  components: {
    securitySchemes: { PostCairnKey: { type: 'http', scheme: 'bearer', bearerFormat: 'PostCairn API key' } },
    schemas: {
      Submission: submission,
      Job: { type: 'object', required: ['id', 'status', 'created_at', 'updated_at', 'upstream_submission_id', 'failure_code'],
        properties: { id: uuid, status: { enum: ['accepted', 'processing', 'submission_unknown', 'submitted', 'failed', 'cancelled'] },
          created_at: timestamp, updated_at: timestamp, upstream_submission_id: { type: ['string', 'null'] }, failure_code: { type: ['string', 'null'] } } },
      Error: { type: 'object', required: ['error', 'request_id'], properties: { request_id: text,
        error: { type: 'object', required: ['code', 'message'], properties: { code: text, message: text } } } },
    },
  },
};
