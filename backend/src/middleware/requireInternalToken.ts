import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { INTERNAL_CALLBACK_TOKEN } from '../config/env.js';

// Phase 5 security review: `provided !== INTERNAL_CALLBACK_TOKEN` (a plain
// string comparison) short-circuits on the first differing byte, so its
// wall-clock time leaks how many leading characters of a guess were
// correct -- a classic timing side channel. Flagged (never fixed) since
// Phase 1. Threat model for this local single-user tool is limited (an
// attacker needs low-jitter local network access to this port and many
// requests to exploit sub-millisecond timing differences), but
// `timingSafeEqual` is a cheap, standard, zero-risk fix, so there is no
// reason to leave the theoretical gap open. Lengths are compared first
// (leaking only the token's length, not its content) since
// `timingSafeEqual` throws on mismatched buffer lengths rather than
// returning false.
function safeTokenEquals(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided);
  const expectedBuf = Buffer.from(expected);
  if (providedBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Guards the internal n8n -> backend callback route. Not reachable without
 * the shared-secret header, matching the plan's requirement that this
 * endpoint is "n8n -> backend only, guarded by a shared-secret header + not
 * reachable from the frontend/public API surface." (Localhost binding /
 * network-level isolation is out of scope for this backend module -- that's
 * a deployment concern for later phases.)
 */
export function requireInternalToken(req: Request, res: Response, next: NextFunction): void {
  const provided = req.header('X-Internal-Token');

  if (!provided) {
    res.status(401).json({
      error: 'unauthorized',
      message: 'Missing X-Internal-Token header',
    });
    return;
  }

  if (!safeTokenEquals(provided, INTERNAL_CALLBACK_TOKEN)) {
    res.status(403).json({
      error: 'forbidden',
      message: 'Invalid X-Internal-Token',
    });
    return;
  }

  next();
}
