import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import * as oidc from 'openid-client';
import { Pool } from 'pg';
import { coreApp } from '../src/core/api.js';

const dsn = process.env.CORE_TEST_API_URL;

test('OIDC discovery, PKCE, nonce, signature, session and logout through the real API', { skip: !dsn }, async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pool = new Pool({ connectionString: dsn });
  const encode = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  let challenge = '';
  let nonce = '';
  let redirectUri = '';
  let issuer = '';
  let tokenRequests = 0;
  const provider = createServer(async (request, response) => {
    response.setHeader('Content-Type', 'application/json');
    if (request.url === '/.well-known/openid-configuration') {
      return response.end(JSON.stringify({
        issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token',
        jwks_uri: issuer + '/keys', response_types_supported: ['code'],
        id_token_signing_alg_values_supported: ['RS256'], code_challenge_methods_supported: ['S256'],
      }));
    }
    if (request.url === '/keys') return response.end(JSON.stringify({
      keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'fixture', alg: 'RS256', use: 'sig' }],
    }));
    if (request.url !== '/token') return response.writeHead(404).end();
    tokenRequests++;
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const params = new URLSearchParams(Buffer.concat(chunks).toString());
    if (params.get('code') !== 'fixture-code' || params.get('redirect_uri') !== redirectUri ||
        createHash('sha256').update(params.get('code_verifier') ?? '').digest('base64url') !== challenge) {
      return response.writeHead(400).end(JSON.stringify({ error: 'invalid_grant' }));
    }
    const iat = Math.floor(Date.now() / 1000);
    const value = encode({ alg: 'RS256', kid: 'fixture' }) + '.' + encode({
      iss: issuer, sub: 'fixture-account', aud: 'fixture-client', iat, exp: iat + 300, nonce,
      email: 'fixture@example.invalid', email_verified: true,
    });
    const jwt = value + '.' + sign('RSA-SHA256', Buffer.from(value), privateKey).toString('base64url');
    return response.end(JSON.stringify({ access_token: 'fixture-access', token_type: 'Bearer', expires_in: 300, id_token: jwt }));
  }).listen(0, '127.0.0.1');
  await once(provider, 'listening');
  issuer = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  const config = await oidc.discovery(new URL(issuer), 'fixture-client', 'fixture-secret', undefined, {
    execute: [oidc.allowInsecureRequests, oidc.enableNonRepudiationChecks],
  });
  const origin = new URL('http://localhost:5173');
  const app = coreApp(pool, config, origin).listen(0, '127.0.0.1');
  await once(app, 'listening');
  const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}/api/v1`;
  try {
    const open = () => fetch(base + '/auth/login', { redirect: 'manual' });
    const initial = await open();
    assert.equal(initial.status, 302);
    const tampered = await fetch(base + '/auth/callback?code=fixture-code&state=wrong', {
      redirect: 'manual', headers: { cookie: initial.headers.getSetCookie()[0].split(';')[0] },
    });
    assert.equal(tampered.status, 401);
    assert.equal(tokenRequests, 0);

    const login = await open();
    const authorization = new URL(login.headers.get('location')!);
    challenge = authorization.searchParams.get('code_challenge')!;
    nonce = authorization.searchParams.get('nonce')!;
    redirectUri = authorization.searchParams.get('redirect_uri')!;
    assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
    assert.ok(challenge && nonce);
    const query = new URLSearchParams({ code: 'fixture-code', state: authorization.searchParams.get('state')! });
    const loginCookie = login.headers.getSetCookie()[0].split(';')[0];
    const callback = await fetch(base + '/auth/callback?' + query, { redirect: 'manual', headers: { cookie: loginCookie } });
    assert.equal(callback.status, 302, await callback.clone().text());
    const cookie = callback.headers.getSetCookie().find(value => value.startsWith('insightforge_session='))!.split(';')[0];
    const me = await fetch(base + '/me', { headers: { cookie } });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).email, 'fixture@example.invalid');
    assert.equal((await fetch(base + '/auth/callback?' + query, { headers: { cookie: loginCookie } })).status, 400);
    assert.equal((await fetch(base + '/auth/logout', { method: 'POST', headers: { cookie, origin: origin.origin } })).status, 204);
    assert.equal((await fetch(base + '/me', { headers: { cookie } })).status, 401);
  } finally {
    await Promise.all([new Promise<void>(resolve => app.close(() => resolve())),
      new Promise<void>(resolve => provider.close(() => resolve())), pool.end()]);
  }
});
