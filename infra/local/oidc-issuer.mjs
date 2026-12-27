import { createServer } from 'node:http';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

const issuer = new URL(process.env.OIDC_ISSUER);
const callback = new URL('/api/v1/auth/callback', process.env.APP_ORIGIN).href;
const client = process.env.OIDC_CLIENT_ID;
const secret = process.env.OIDC_CLIENT_SECRET;
if (issuer.protocol !== 'http:' || issuer.hostname !== '127.0.0.1' ||
    new URL(callback).hostname !== 'localhost' || !client || !secret) {
  throw new Error('The demonstration issuer accepts only local configuration.');
}
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const codes = new Map();
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');

const server = createServer(async (req, res) => {
  const path = new URL(req.url, issuer);
  const json = (data, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));
  if (req.method === 'GET' && path.pathname === '/.well-known/openid-configuration') {
    return json({
      issuer: issuer.origin, authorization_endpoint: issuer.origin + '/authorize',
      token_endpoint: issuer.origin + '/token', jwks_uri: issuer.origin + '/keys',
      response_types_supported: ['code'], id_token_signing_alg_values_supported: ['RS256'],
      token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
      code_challenge_methods_supported: ['S256'],
    });
  }
  if (req.method === 'GET' && path.pathname === '/keys') {
    return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'local-demo', alg: 'RS256', use: 'sig' }] });
  }
  if (req.method === 'GET' && path.pathname === '/authorize') {
    const values = path.searchParams;
    const challenge = values.get('code_challenge') ?? '';
    const state = values.get('state') ?? '';
    const nonce = values.get('nonce') ?? '';
    if (values.get('client_id') !== client || values.get('redirect_uri') !== callback ||
        values.get('response_type') !== 'code' || values.get('code_challenge_method') !== 'S256' ||
        !/^[A-Za-z0-9_-]{43}$/.test(challenge) || !state || !nonce) return json({ error: 'invalid_request' }, 400);
    for (const [token, entry] of codes) if (entry.expires <= Date.now()) codes.delete(token);
    if (codes.size >= 50) return json({ error: 'temporarily_unavailable' }, 429);
    const code = randomBytes(32).toString('base64url');
    codes.set(code, { challenge, nonce, expires: Date.now() + 60_000 });
    const redirect = new URL(callback);
    redirect.search = new URLSearchParams({ code, state }).toString();
    return res.writeHead(302, { Location: redirect.href, 'Cache-Control': 'no-store' }).end();
  }
  if (req.method === 'POST' && path.pathname === '/token') {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) return json({ error: 'invalid_request' }, 413);
      chunks.push(chunk);
    }
    const params = new URLSearchParams(Buffer.concat(chunks).toString());
    const basic = Buffer.from(client + ':' + secret).toString('base64');
    if (req.headers.authorization !== 'Basic ' + basic &&
        (params.get('client_id') !== client || params.get('client_secret') !== secret)) {
      return json({ error: 'invalid_client' }, 401);
    }
    const code = params.get('code');
    const proof = codes.get(code);
    codes.delete(code);
    const verifier = params.get('code_verifier') ?? '';
    if (params.get('grant_type') !== 'authorization_code' || !proof || proof.expires <= Date.now() ||
        params.get('redirect_uri') !== callback || proof.challenge !== createHash('sha256').update(verifier).digest('base64url')) {
      return json({ error: 'invalid_grant' }, 400);
    }
    const now = Math.floor(Date.now() / 1000);
    const claims = b64({ alg: 'RS256', kid: 'local-demo' }) + '.' + b64({
      iss: issuer.origin, aud: client, sub: 'synthetic-local-tester', email: 'demo@example.invalid', email_verified: true,
      nonce: proof.nonce, iat: now, exp: now + 300,
    });
    const id_token = claims + '.' + sign('RSA-SHA256', Buffer.from(claims), privateKey).toString('base64url');
    return json({ id_token, access_token: randomBytes(32).toString('base64url'), token_type: 'Bearer', expires_in: 300 });
  }
  return json({ error: 'not_found' }, 404);
});
server.listen(Number(issuer.port), '127.0.0.1');
