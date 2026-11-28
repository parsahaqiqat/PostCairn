import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import fastify, { type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import { MailError, mailClient } from '../../../packages/jmap/client.mjs';
import { registerAuth } from './auth.js';
import { registerAuthenticator } from './authenticator.js';
import { registerMailbox } from './mailbox.js';
import { registerPublicApi } from './jobs.js';
import { ApiError, mailBase, pool } from './system.js';
import { registerContacts } from './contacts.js';
import { registerAdmin } from './admin.js';
import { openApi } from './openapi.js';
import { registerPreferences } from './preferences.js';
import { registerRules } from './rules.js';
import { log } from './log.js';
import { registerMcp } from './mcp-server.js';

@Module({})
class PostCairnModule {}

const instance: FastifyInstance = fastify({ trustProxy: (_address, hop) => hop === 0, bodyLimit: 512 * 1024,
  requestTimeout: 30000, requestIdHeader: false, genReqId: () => randomUUID() });
const app = await NestFactory.create(PostCairnModule, new FastifyAdapter(instance), { logger: false });
// Browser traffic can share a single office egress address. Keep tighter limits on grants and submissions.
await instance.register(rateLimit, { max: 600, timeWindow: '1 minute' });

instance.addHook('onSend', (request, reply, _payload, done) => {
  reply.header('cache-control', 'no-store, no-transform').header('x-content-type-options', 'nosniff')
    .header('referrer-policy', 'no-referrer').header('x-request-id', request.id);
  done();
});

instance.addHook('onResponse', (request, reply, done) => {
  const route = request.routeOptions.url ?? 'unmatched';
  if (reply.statusCode >= 400 || (route !== '/health/live' && route !== '/api/health/ready')) {
    log(reply.statusCode >= 500 ? 'error' : 'info', 'http.response', {
      requestId: request.id, method: request.method, route, status: reply.statusCode, elapsedMs: Math.round(reply.elapsedTime),
    });
  }
  done();
});

instance.get('/health/live', async () => ({ status: 'ok' }));
instance.get('/api/v1/openapi.json', async () => openApi);
instance.get('/api/health/ready', async (_request, reply) => {
  const status = await Promise.allSettled([
    pool.query('SELECT 1 FROM schema_migrations LIMIT 1'),
    mailClient(mailBase(), '').fetch('/healthz/live').then((response) => response.body?.cancel()),
  ]);
  const ready = status.every((value) => value.status === 'fulfilled');
  return reply.code(ready ? 200 : 503).send({ status: ready ? 'ready' : 'unavailable' });
});

registerAuth(instance);
registerAuthenticator(instance);
registerMailbox(instance);
registerPublicApi(instance);
registerAdmin(instance);
registerContacts(instance);
registerPreferences(instance);
registerRules(instance);
registerMcp(instance);

await app.init();
instance.setErrorHandler((error, request, reply) => {
  const response = (status: number, code: string, message: string) =>
    reply.code(status).send({ error: { code, message }, request_id: request.id });
  if (error instanceof ApiError) return response(error.status, error.code, error.message);
  if (error instanceof MailError) return response(error.status, 'MAIL_REQUEST_FAILED', 'The mail server could not complete the request.');
  if (error instanceof ZodError) return response(400, 'INVALID_REQUEST', 'One or more request fields are invalid.');
  const http = error as { statusCode?: number };
  if (http.statusCode === 413) return response(413, 'PAYLOAD_TOO_LARGE', 'This request exceeds the size limit.');
  if (http.statusCode === 429) return response(429, 'RATE_LIMITED', 'Too many requests.');
  if (http.statusCode && http.statusCode < 500) return response(http.statusCode, 'INVALID_REQUEST', 'The request could not be read.');
  log('error', 'http.unexpected_error', { requestId: request.id, category: (error as Error).name });
  return response(500, 'REQUEST_FAILED', 'This request could not be completed.');
});

app.enableShutdownHooks();
await app.listen(3000, '0.0.0.0');
log('info', 'http.started');
