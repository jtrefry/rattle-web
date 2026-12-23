#!/bin/sh
# Copyright 2026 James Trefry
# SPDX-License-Identifier: MIT
#
# Check src/client.ts as an app gets it: strict types, and the run-time
# checks of answers. Needs Node 22.6 or later, and npm to fetch TypeScript.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cat >"$work/api.ts" <<'TS'
export interface Account { username: string; note?: string | null; ids: Array<number>; level: "Easy" | "Hard" }
export interface NewName { username: string }
export interface Routes {
  "PUT /me/username": { body: NewName; answer: Account };
  "GET /snakes/{id}": { body: undefined; answer: Account };
}
const types: Record<string, Shape> = {
  Account: {type: "object", properties: {username: {type: "string"}, note: {anyOf: [{type: "string"}, {type: "null"}]},
    ids: {type: "array", items: {type: "integer"}}, level: {type: "string", enum: ["Easy", "Hard"]}}, required: ["username", "ids", "level"]},
};
const answers: Partial<Record<keyof Routes, Shape>> = {
  "PUT /me/username": {$ref: "Account"}, "GET /snakes/{id}": {$ref: "Account"},
};
TS
cat "$root/src/client.ts" >>"$work/api.ts"
cat >"$work/test.ts" <<'TS'
import assert from "node:assert/strict";
import {api, ApiError} from "./api.ts";
const good = {username: "ada", ids: [1], level: "Hard"};
let seen: {path: string; init: RequestInit} | undefined;
let reply: () => Response = () => Response.json(good);
globalThis.fetch = async (path, init) => { seen = {path: String(path), init: init ?? {}}; return reply(); };
console.error = () => {};
const account = await api("PUT /me/username", {username: "ada"});
assert.equal(account.username, "ada");
assert.equal(seen?.init.method, "PUT");
assert.equal(seen?.init.body, '{"username":"ada"}');
await api("GET /snakes/{id}", undefined, {path: {id: "a/b"}});
assert.equal(seen?.path, "/snakes/a%2Fb");
assert.equal(seen?.init.body, undefined);
for (const extra of [{note: null}, {note: "x"}, {newer: 1}]) {
  reply = () => Response.json({...good, ...extra});
  await api("GET /snakes/{id}");
}
for (const wrong of [{username: 1}, {ids: [1.5]}, {ids: {}}, {level: "Odd"}, {note: 3}, {username: undefined}]) {
  reply = () => Response.json({...good, ...wrong});
  await assert.rejects(api("GET /snakes/{id}"), /could not be read/, JSON.stringify(wrong));
}
reply = () => Response.json({error: "taken"}, {status: 409});
await assert.rejects(api("PUT /me/username", {username: "x"}), (error) => error instanceof ApiError && error.status === 409 && error.message === "taken");
reply = () => { throw new TypeError("offline"); };
await assert.rejects(api("GET /snakes/{id}"), (error) => error instanceof ApiError && error.status === 0);
// @ts-expect-error A misspelled field does not compile.
void (() => api("PUT /me/username", {user: "ada"}));
// @ts-expect-error Nor does a route that is not there.
void (() => api("GET /nothing"));
// @ts-expect-error Nor does a missing body.
void (() => api("PUT /me/username"));
console.log("client: all checks passed");
TS
cd "$work"
printf '{"private":true,"type":"module"}' >package.json
npm install --silent --no-audit --no-fund typescript@5.9.3 @types/node@22
npx tsc --noEmit --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --noPropertyAccessFromIndexSignature \
  --noImplicitReturns --noUnusedLocals --erasableSyntaxOnly --allowImportingTsExtensions \
  --module esnext --moduleResolution bundler --target es2022 --lib es2022,dom,dom.iterable --types node --skipLibCheck test.ts
node --experimental-strip-types --no-warnings test.ts
