'use strict';
// Netlify's current functions runtime for `handler(event, context)` functions.
//
// WHY: a function in "Lambda compatibility mode" (`exports.handler = ...`) shares AWS Lambda's 4 KB limit on ALL environment
// variables, and ONE such function fails the whole deploy. The current runtime has no such limit. Netlify picks the runtime by READING
// the file (it does not run it): a default export and NO `exports.handler = ` line means current. So every file in netlify/functions
// says `const handler = async function (event) {...}` and ends with
//
//   const { modern } = require("../lib/fn-modern.js");
//   exports.default = modern(exports, handler);
//
// Exactly those two lines: `exports.default = require(...).modern(...)` in one line is NOT recognised and stays in the old mode.
// The handler keeps the old event in / result out shape, and is still there as `require(file).handler` for tests and for functions that
// call each other. Guard: tests/netlify-modern.test.js. Details: docs/claude/architecture.md, "Netlify functions".
//
// WHY NOT @netlify/aws-lambda-compat (official): it throws on a handler that returns nothing (a background job would then be RETRIED) and
// on a 204/304 with an empty body, drops a byte-order mark, and asks for Node 22 while the build pins 20.

const NO_BODY = new Set([204, 205, 304]); // the Response constructor refuses any body, even '', for these

async function toEvent(request, context) {
  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers); // names in lower case, as before
  if (!headers.host) headers.host = url.host;
  // hrm-session, act-as, passkey and signup rate-limit on the caller's address.
  if (!headers['x-nf-client-connection-ip'] && context && context.ip) headers['x-nf-client-connection-ip'] = String(context.ip);
  const multiQuery = {};
  for (const k of new Set(url.searchParams.keys())) multiQuery[k] = url.searchParams.getAll(k);

  // Exact bytes: plain text when the bytes are valid UTF-8 (whatever the content type says), base64 otherwise.
  const bytes = Buffer.from(await request.arrayBuffer());
  const text = bytes.toString('utf8');
  const isText = Buffer.from(text, 'utf8').equals(bytes);
  return {
    httpMethod: request.method,
    path: url.pathname,
    rawUrl: request.url,
    rawQuery: url.search.slice(1),
    headers,
    multiValueHeaders: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, [v]])),
    queryStringParameters: Object.fromEntries(url.searchParams), // {} when there are none; the last one wins when a name repeats
    multiValueQueryStringParameters: multiQuery,
    body: bytes.length ? (isText ? text : bytes.toString('base64')) : null,
    isBase64Encoded: !isText,
  };
}

function toResponse(result) {
  if (result === undefined || result === null) return new Response(null, { status: 204 }); // a job that returns nothing
  const headers = new Headers();
  for (const [k, v] of Object.entries(result.headers || {})) if (v !== undefined && v !== null) headers.set(k, String(v));
  for (const [k, vs] of Object.entries(result.multiValueHeaders || {})) {
    headers.delete(k);
    for (const v of [].concat(vs)) headers.append(k, String(v)); // several Set-Cookie lines stay several lines
  }
  const status = Number(result.statusCode);
  let body = result.body;
  if (body === undefined || body === null || body === '' || NO_BODY.has(status)) body = null;
  else body = result.isBase64Encoded ? Buffer.from(String(body), 'base64') : String(body);
  return new Response(body, { status, headers });
}

// A handler that throws still throws here: the runtime answers 5xx, and retries a background job, exactly as before.
function modern(exportsObject, handler) {
  exportsObject.handler = handler;
  return async function (request, context) {
    return toResponse(await handler(await toEvent(request, context), { awsRequestId: (context && context.requestId) || '' }));
  };
}

module.exports = { modern, toEvent, toResponse };
