import { createHash, randomBytes } from 'node:crypto';
import { Router, type Request } from 'express';
import * as oidc from 'openid-client';
import type { Pool } from 'pg';
import { CoreError, transaction } from './db.js';
import { asyncRoute } from './http.js';

const sessionCookie = 'insightforge_session';
const loginCookie = 'insightforge_login';
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const token = () => randomBytes(32).toString('base64url');

function cookie(req: Request, name: string): string | undefined {
  const value = req.headers.cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(name + '='))?.slice(name.length + 1);
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
}

export async function actorFromSession(pool: Pool, req: Request): Promise<string> {
  const key = cookie(req, sessionCookie);
  if (!key) throw new CoreError(401, 'session_required', 'Sign in to continue.');
  const row = await transaction(pool, async db => (await db.query<{ user_id: string }>(
    'select user_id from sessions where token_digest=$1 and expires_at>now()', [digest(key)],
  )).rows[0]);
  if (!row) throw new CoreError(401, 'session_expired', 'Sign in to continue.');
  return row.user_id;
}

export function identityRouter(pool: Pool, config: oidc.Configuration, origin: URL): Router {
  const router = Router();
  const callback = new URL('/api/v1/auth/callback', origin);
  const cookieOptions = { httpOnly: true, sameSite: 'lax' as const, secure: origin.protocol === 'https:', path: '/api/v1' };

  router.get('/auth/login', asyncRoute(async (_req, res) => {
    const flow = token();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const verifier = oidc.randomPKCECodeVerifier();
    await transaction(pool, async db => {
      await db.query('delete from oidc_attempts where expires_at<=now()');
      await db.query(
        "insert into oidc_attempts values ($1,$2,$3,$4,now()+interval '10 minutes')",
        [digest(flow), state, nonce, verifier],
      );
    });
    const location = oidc.buildAuthorizationUrl(config, {
      redirect_uri: callback.href, scope: 'openid email', state, nonce,
      code_challenge_method: 'S256', code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    });
    res.cookie(loginCookie, flow, { ...cookieOptions, maxAge: 600_000 }).redirect(location.href);
  }));

  router.get('/auth/callback', asyncRoute(async (req, res) => {
    const flow = cookie(req, loginCookie);
    if (!flow) throw new CoreError(400, 'login_expired', 'Restart sign-in.');
    const attempt = await transaction(pool, async db => (await db.query<{
      state: string; nonce: string; verifier: string;
    }>('delete from oidc_attempts where token_digest=$1 and expires_at>now() returning state,nonce,verifier', [digest(flow)])).rows[0]);
    if (!attempt) throw new CoreError(400, 'login_expired', 'Restart sign-in.');
    const redirect = new URL(callback);
    redirect.search = new URL(req.originalUrl, origin).search;
    let claims: ReturnType<oidc.TokenEndpointResponseHelpers['claims']>;
    try {
      claims = (await oidc.authorizationCodeGrant(config, redirect, {
        expectedState: attempt.state, expectedNonce: attempt.nonce,
        pkceCodeVerifier: attempt.verifier, idTokenExpected: true,
      })).claims();
    } catch {
      throw new CoreError(401, 'login_failed', 'Sign-in could not be verified.');
    }
    if (!claims || typeof claims.email !== 'string' || claims.email_verified !== true) {
      throw new CoreError(403, 'verified_email_required', 'A verified email is required.');
    }
    const identity = { issuer: claims.iss, subject: claims.sub, email: claims.email };
    const session = token();
    const old = cookie(req, sessionCookie);
    await transaction(pool, async db => {
      const { rows: [user] } = await db.query<{ id: string }>(
        `insert into users(issuer,subject,email) values ($1,$2,$3)
         on conflict(issuer,subject) do update set email=excluded.email returning id`,
        [identity.issuer, identity.subject, identity.email],
      );
      if (old) await db.query('delete from sessions where token_digest=$1', [digest(old)]);
      await db.query("insert into sessions values ($1,$2,now()+interval '8 hours')", [digest(session), user.id]);
    });
    res.clearCookie(loginCookie, cookieOptions).cookie(sessionCookie, session, {
      ...cookieOptions, maxAge: 28_800_000,
    }).redirect('/w');
  }));

  router.post('/auth/logout', asyncRoute(async (req, res) => {
    const session = cookie(req, sessionCookie);
    if (session) await transaction(pool, db => db.query('delete from sessions where token_digest=$1', [digest(session)]));
    res.clearCookie(sessionCookie, cookieOptions).sendStatus(204);
  }));

  return router;
}
