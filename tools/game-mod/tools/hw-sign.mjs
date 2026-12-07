// The X-HW-ApCh header the game sends with every request to a .hw path (since about 2026-11-30; by 2026-12-06 the server
// answers an unsigned request with an empty 200 instead of refusing it). From the game script's request signer (index
// 825f2aff…, the webpack module that the dependencies script's URL loader imports as `.d`):
//
//   X-HW-ApCh: <time>.<user>.<nonce>.<md5>
//     time   Date.now(), milliseconds
//     user   the logged-in user id, -1 when logged out
//     nonce  16 random bytes as 32 lowercase hex digits
//     md5    lowercase hex MD5 of the UTF-8 bytes of
//            method \n path \n time \n user \n nonce \n payload \n SALT
//
// method is GET or POST; path the URL's pathname (`/get_level.hw`); payload the form body exactly as sent for a POST, the
// query string without its `?` for a GET. SALT is a constant in the game script; if signed requests start coming back
// empty again after a game update, find `"X-HW-ApCh"` in the new deobfuscated index (tools/build.mjs), follow the
// signer it calls, and take the string after the last `\n` (or set HW_APCH_SALT).
import { createHash, randomBytes } from 'node:crypto';

export const SALT = process.env.HW_APCH_SALT ?? 'xPk7YsZC6p3oFucYl5g0F';

export function apCh(method, path, payload = '', userId = -1, { time = Date.now(), nonce = randomBytes(16).toString('hex') } = {}) {
  const text = [method, path, time, userId, nonce, payload, SALT].join('\n');
  return `${time}.${userId}.${nonce}.${createHash('md5').update(text, 'utf8').digest('hex')}`;
}
