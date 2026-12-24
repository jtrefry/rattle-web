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
  "GET /snakes/{id}": { path: { id: string }; body: undefined; answer: Account };
  "GET /dens/{den}": { path: { den: number }; query: { name: string; level?: number | undefined; with?: Array<string> | undefined }; body: undefined; answer: Account };
  "GET /snakes": { query: { after?: string | undefined; done?: boolean | undefined }; body: undefined; answer: Account };
}
export interface Say { type: "say"; text: string }
export type ToBrowser = Heard | { type: "bye" };
export interface Heard { type: "heard"; at: [number, number]; votes: Record<string, number> }
export interface Sockets { "/live": { takes: Say; sends: ToBrowser } }
const sends: Record<keyof Sockets, Shape> = {"/live": {anyOf: [{$ref: "Heard"}, {type: "object", properties: {type: {type: "string", enum: ["bye"]}}, required: ["type"]}]}};
const types: Record<string, Shape> = {
  Heard: {type: "object", properties: {type: {type: "string", enum: ["heard"]}, at: {type: "array", prefixItems: [{type: "number"}, {type: "number"}]},
    votes: {type: "object", additionalProperties: {type: "integer"}}}, required: ["type", "at", "votes"]},
  Account: {type: "object", properties: {username: {type: "string"}, note: {anyOf: [{type: "string"}, {type: "null"}]},
    ids: {type: "array", items: {type: "integer"}}, level: {type: "string", enum: ["Easy", "Hard"]}}, required: ["username", "ids", "level"]},
};
const answers: Partial<Record<keyof Routes, Shape>> = {
  "PUT /me/username": {$ref: "Account"}, "GET /snakes/{id}": {$ref: "Account"}, "GET /snakes": {$ref: "Account"}, "GET /dens/{den}": {$ref: "Account"},
};
TS
cat "$root/src/client.ts" >>"$work/api.ts"
cat >"$work/test.ts" <<'TS'
import assert from "node:assert/strict";
import {api, ApiError, connect} from "./api.ts";
import type {ToBrowser} from "./api.ts";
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
await api("GET /dens/{den}", undefined, {path: {den: 3}, query: {name: "a b&c", level: undefined, with: ["x", "y"]}});
assert.equal(seen?.path, "/dens/3?name=a+b%26c&with=x&with=y");
await api("GET /snakes");
assert.equal(seen?.path, "/snakes");
await api("GET /snakes", undefined, {query: {after: "", done: false}});
assert.equal(seen?.path, "/snakes?after=&done=false");
for (const extra of [{note: null}, {note: "x"}, {newer: 1}]) {
  reply = () => Response.json({...good, ...extra});
  await api("GET /snakes");
}
for (const wrong of [{username: 1}, {ids: [1.5]}, {ids: {}}, {level: "Odd"}, {note: 3}, {username: undefined}]) {
  reply = () => Response.json({...good, ...wrong});
  await assert.rejects(api("GET /snakes"), /could not be read/, JSON.stringify(wrong));
}
reply = () => Response.json({error: "taken"}, {status: 409});
await assert.rejects(api("PUT /me/username", {username: "x"}), (error) => error instanceof ApiError && error.status === 409 && error.message === "taken");
reply = () => { throw new TypeError("offline"); };
await assert.rejects(api("GET /snakes"), (error) => error instanceof ApiError && error.status === 0);
// @ts-expect-error A misspelled field does not compile.
void (() => api("PUT /me/username", {user: "ada"}));
// @ts-expect-error Nor does a route that is not there.
void (() => api("GET /nothing"));
// @ts-expect-error Nor does a missing body.
void (() => api("PUT /me/username"));
// @ts-expect-error Nor does a missing value in the path.
void (() => api("GET /snakes/{id}"));
// @ts-expect-error Nor a missing query that the route needs.
void (() => api("GET /dens/{den}", undefined, {path: {den: 3}}));
// @ts-expect-error Nor one that it does not know.
void (() => api("GET /snakes", undefined, {query: {before: "x"}}));
class FakeSocket extends EventTarget {
  static OPEN = 1;
  static last: FakeSocket;
  readyState = 0;
  sent: string[] = [];
  url: string;
  constructor(url: string) { super(); this.url = url; FakeSocket.last = this; }
  send(text: string) { this.sent.push(text); }
}
Object.assign(globalThis, {WebSocket: FakeSocket, location: {protocol: "https:", host: "a.test"}});
const heard: ToBrowser[] = [];
const live = connect("/live", (message) => heard.push(message));
assert.equal(FakeSocket.last.url, "wss://a.test/live");
live.send({type: "say", text: "early"});
FakeSocket.last.readyState = 1;
live.send({type: "say", text: "hi"});
assert.deepEqual(FakeSocket.last.sent, ['{"type":"say","text":"hi"}']);
const tell = (data: unknown) => FakeSocket.last.dispatchEvent(Object.assign(new Event("message"), {data}));
tell('{"type":"heard","at":[1,2.5],"votes":{"a":1}}');
tell('{"type":"bye"}');
for (const wrong of ['{"type":"heard","at":[1],"votes":{}}', '{"type":"heard","at":[1,2],"votes":{"a":"1"}}', '{"type":"new"}', "not json", "null"]) tell(wrong);
assert.deepEqual(heard.map((message) => message.type), ["heard", "bye"]);
// @ts-expect-error A message of the wrong shape does not compile.
void (() => live.send({type: "say", txt: "hi"}));
console.log("client: all checks passed");
TS
cd "$work"
printf '{"private":true,"type":"module"}' >package.json
npm install --silent --no-audit --no-fund typescript@5.9.3 @types/node@22
npx tsc --noEmit --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --noPropertyAccessFromIndexSignature \
  --noImplicitReturns --noUnusedLocals --erasableSyntaxOnly --allowImportingTsExtensions \
  --module esnext --moduleResolution bundler --target es2022 --lib es2022,dom,dom.iterable --types node --skipLibCheck test.ts
node --experimental-strip-types --no-warnings test.ts
