import { z } from 'zod';
import { businessInput, publicSearchInput, researchInput, workspaceInput } from './contracts.js';

function operation(summary: string, description: string, status = 200, input?: z.ZodType) {
  return {
    summary,
    responses: { [status]: { description } },
    ...(input && { requestBody: { required: true, content: { 'application/json': { schema: z.toJSONSchema(input) } } } }),
  };
}

const org = '/orgs/{org}';
const business = org + '/businesses/{id}';
const job = org + '/jobs/{id}';
const uuidParam = (name: string) => ({ name, in: 'path', required: true, schema: { type: 'string', format: 'uuid' } });
const header = (name: string, required: boolean) => ({ name, in: 'header', required, schema: { type: 'string' } });

export const coreOpenApi = {
  openapi: '3.1.0',
  info: { title: 'InsightForge Core API', version: '1.0.0' },
  servers: [{ url: '/api/v1' }],
  components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'insightforge_session' } } },
  security: [{ session: [] }],
  paths: {
    '/auth/login': { get: { ...operation('Start OIDC login', 'Redirect to identity provider', 302), security: [] } },
    '/auth/callback': { get: { ...operation('Complete OIDC login', 'Redirect with session cookie', 302), security: [] } },
    '/auth/logout': { post: operation('Revoke session', 'Session revoked', 204) },
    '/me': { get: operation('Read identity', 'Authenticated account') },
    '/orgs': { get: operation('List workspaces', 'Memberships'), post: operation('Create workspace', 'Workspace created', 201, workspaceInput) },
    [org]: { parameters: [uuidParam('org')], patch: operation('Rename workspace', 'Updated workspace', 200, workspaceInput) },
    [org + '/businesses']: {
      parameters: [uuidParam('org')],
      get: { ...operation('List businesses', 'Page of businesses'), parameters: [{ ...uuidParam('after'), in: 'query', required: false }] },
      post: operation('Create business', 'Business created', 201, businessInput),
    },
    [business]: {
      parameters: [uuidParam('org'), uuidParam('id')],
      get: operation('Read business', 'Business and revision'),
      patch: { ...operation('Update business', 'Updated business and revision', 200, businessInput.partial()), parameters: [header('If-Match', true)] },
      delete: operation('Archive business', 'Business archived', 204),
    },
    [org + '/research-requests']: {
      parameters: [uuidParam('org')],
      post: { ...operation('Submit research', 'Accepted job receipt', 202, researchInput), parameters: [header('Idempotency-Key', true)] },
    },
    [org + '/public-search']: {
      parameters: [uuidParam('org')],
      post: operation('Discover public source pages', 'Candidate links and search provider status', 200, publicSearchInput),
    },
    [job]: { parameters: [uuidParam('org'), uuidParam('id')], get: operation('Read job', 'Job state') },
    [org + '/jobs']: { parameters: [uuidParam('org')], get: operation('List recent jobs', 'Workspace research history') },
    [job + '/events']: {
      parameters: [uuidParam('org'), uuidParam('id')],
      get: {
        summary: 'Stream job events',
        parameters: [header('Last-Event-ID', false)],
        responses: { 200: { description: 'Job events', content: { 'text/event-stream': {} } } },
      },
    },
    [job + '/cancel']: { parameters: [uuidParam('org'), uuidParam('id')], post: operation('Cancel research', 'Cancelled job') },
    [org + '/reports/{report}/versions/{version}']: {
      parameters: [uuidParam('org'), uuidParam('report'), uuidParam('version')],
      get: operation('Read approved report', 'Immutable version and export status'),
    },
    [org + '/reports/{report}/versions/{version}/exports/pdf']: {
      parameters: [uuidParam('org'), uuidParam('report'), uuidParam('version')],
      get: { summary: 'Download the verified private PDF',
        responses: { 200: { description: 'Approved PDF', content: { 'application/pdf': {} } } } },
    },
  },
};
