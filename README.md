<p align="center">
  <img src="docs/brand/banner.jpg" width="100%" alt="Rattle Web: Your AI writes the web app. The compiler checks its work. The picture is of Auroraborn, a green rattlesnake under the northern lights.">
</p>

<h1 align="center">Rattle Web</h1>

<p align="center">
  <b>Your AI writes the web app. The compiler checks its work.</b><br>
  An open source web framework for <a href="https://github.com/anthropics/rattle">Rattle</a>, designed for building with AI coding agents.
</p>

<p align="center">
  <a href="https://github.com/jtrefry/rattle-web/actions/workflows/test.yml"><img src="https://github.com/jtrefry/rattle-web/actions/workflows/test.yml/badge.svg?branch=main" alt="Tests"></a>
  <img src="https://img.shields.io/badge/never_panics-proved-12a071" alt="Never panics: proved">
  <img src="https://img.shields.io/badge/status-research_preview-orange" alt="Status: research preview">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
</p>

<p align="center">
  <a href="https://rattletrail.com"><b>Play the showcase</b></a> · <a href="#start-an-app">Start an app</a> · <a href="GUIDE.md">Build an app in 9 steps</a> · <a href="docs/reference.md">Reference</a> · <a href="llms.txt">For AI agents</a>
</p>

---

AI can write a web app in minutes. Then someone has to read all of it, looking for the one route that forgot to check who is asking, or the one line that takes the server down.

Rattle Web hands that part of the review to the compiler:

- **Forget to protect a route, and it does not build.** Each route needs a signed-in user or the word `public`.
- **Write code that could panic, and it does not build.** One line, `#![never_panics]`, has the compiler *prove* that nothing in your app can panic, from `main` down. It is a proof, not a lint or a test.
- **Forget to escape some text, and nothing happens.** Text is always escaped. There is nothing to remember.

Your agent reads the error, fixes the line, and builds again. You review what the app does, not whether it has the usual holes.

## A whole app

```rust
#![dialect(Rust)]
#![never_panics]

use std::net::SocketAddr;
use std::process::ExitCode;

use axum::{Path, ServeConfig};
use web::{Html, Page, Site};

#[derive(Clone)]
struct App {}

impl Site for App {}

web::routes! { App {
    /// Greet somebody by name
    GET "/hello/{name}" public => hello,
} }

fn hello(Path(name): Path<String>) -> Page {
    let mut page = Html::new();
    page.doctype().element("html", &[("lang", "en")], |html| {
        html.element("head", &[], |head| {
            head.element_text("title", &[], "Hello");
        });
        html.element("body", &[], |body| {
            body.element_text("h1", &[], &format!("Hello, {name}!"));
        });
    });
    Page(page)
}

fn main() -> ExitCode {
    let address = SocketAddr::from(([127, 0, 0, 1], 3000));
    axum::exit(axum::run(App {}, address, ServeConfig::new()))
}
```

This is a complete program, and CI builds it on every change. Ask for `/hello/<script>` and you get harmless text. The page already has a strict Content Security Policy, a request log, size limits, timeouts, and a clean shutdown, and none of its code can panic.

Take out the word `public`, and the build stops: `hello` has no signed-in user, so its arguments do not implement `StartsWithCaller`.

## Why build with this when AI writes the code

Coding agents are good at features and bad at remembering, every single time, the detail that was not in the prompt. So the details are not left to memory:

| What is easy to forget | What happens here |
|---|---|
| Checking who is asking | **Does not build**, unless the route says `public` |
| An index out of range, an overflow, an `unwrap` | **Does not build** under `#![never_panics]` |
| A route that an earlier route hides | **Does not build** |
| Escaping what a user typed | Always escaped. Raw markup takes `Html::trusted`, which is easy to search for |
| Forged posts from other sites | Refused with `403`, with no tokens to add |
| Security headers | On every response: strict CSP, Trusted Types, `nosniff`, no framing |
| Safe cookie flags | Sessions are signed, expire, and set `HttpOnly`, `Secure`, and `SameSite` |
| Keeping the front end in step with the back end | A TypeScript client is made from your Rattle types, and checks every answer as it arrives |

And it stays easy to work in, for an agent or for you:

- **One way to do each thing.** Handlers are plain functions. All the routes are in one table, with their docs beside them.
- **Errors an agent can act on.** The build names the function and the line. A request with a bad field gets `$.done: expected a bool`.
- **A guide with checks.** Every step of [GUIDE.md](GUIDE.md) ends in a command that says whether it worked.

## What is in the box

- **Pages** rendered on the server into one buffer, or streamed a section at a time
- **Updates without reloads** from HTML attributes, with a script of about 1.5 KB gzipped. Pages work without it, too
- **Forms, cookies, and JSON routes**, checked against your types
- **Islands**: web components for the parts that need real JavaScript, with integrity hashes
- **Assets** with hashed names, gzip, `ETag`, and long caching, prepared once at the start

And what you add when you need it, so that a site carries only what it uses:

- **[Signed sessions](https://github.com/jtrefry/rattle-session)** that keep nothing on the server
- **[Passkeys](https://github.com/jtrefry/rattle-passkey)**: sign in with a face, fingerprint, or PIN. No passwords to store
- **[WebSockets](https://github.com/jtrefry/rattle-websocket)** with messages of your own types
- **[A TypeScript client](https://github.com/jtrefry/rattle-typescript)** made from your routes, typed on both sides
- **[Rate limits](https://github.com/jtrefry/rattle-rate-limit)** for each caller

## Seen in the wild: a multiplayer 3D game

[![A hiker on a forest path at a coiled golden rattlesnake, with a red ring that shows how far it can bite.](https://raw.githubusercontent.com/jtrefry/rattle-trail/main/docs/images/trail.jpg)](https://rattletrail.com)

**[Play it now](https://rattletrail.com)**, free in your browser. [Rattle Trail](https://github.com/jtrefry/rattle-trail) is the showcase for Rattle Web. It is built on this framework and its sister, [Rattle Tiny API](https://github.com/jtrefry/rattle-tiny-api), with AI writing the code. It has passkey accounts, a live world over WebSockets, and about 30 routes.

- Both of its servers are proved never to panic, from `main` down.
- The game server is one 2.9 MB program.
- With 60 bots playing on the build machine, half of all moves showed up on their player's own screen within 0.4 ms, before any network time.

When the proof was switched on for the whole game, 13 functions needed a change. The rest was ordinary code that already passed.

## Start an app

On x86-64 Linux, with `git`, `python3`, and [Bazelisk](https://github.com/bazelbuild/bazelisk) installed as `bazel`:

```sh
git clone https://github.com/jtrefry/rattle-framework
python3 rattle-framework/scripts/app.py new my-app --web
cd my-app && bazel test //...
```

That is a small site that works, with its tests and CI. [The guide](GUIDE.md) goes on from there, and [start an app](https://github.com/jtrefry/rattle-framework/blob/main/docs/start.md) says how to add sign-in, records and the rest.

## Work on Rattle Web itself

The compiler and the libraries sit side by side in one folder:

```sh
mkdir rattle-dev && cd rattle-dev
git clone https://github.com/anthropics/rattle
git -C rattle checkout 3237c1496bb7566637d2bacf51c67d8c984d4e56
for name in base html http json crypto axum gzip session typescript web; do git clone https://github.com/jtrefry/rattle-$name; done

# A prebuilt compiler, so you need not bootstrap it
mkdir -p rattle/rattle/build
curl -fsSL -o rattle/rattle/build/rattle https://github.com/jtrefry/rattle-tiny-api/releases/download/rattle-3237c14/rattle
echo "f33002fbf311d44a0c1d4df229dbcbed5bdb06e401a992fb12f615fdc35747e0  rattle/rattle/build/rattle" | sha256sum -c
chmod +x rattle/rattle/build/rattle
```

Then run the program above, and open <http://127.0.0.1:3000/hello/you>:

```sh
cd rattle-web && bazel run //:hello
```

The first build also checks the proofs of the standard library and every library here, which takes 10 minutes or more. Later builds reuse them.

## Give it to your AI

Paste this into Claude Code, Cursor, or any coding agent, on x86-64 Linux with `git`, `python3` and `bazel`:

```text
Build me [your idea] with Rattle Web, on this x86-64 Linux machine. First read
https://raw.githubusercontent.com/jtrefry/rattle-web/main/llms.txt and the
guide that it links to, and start the app with the script named there. Keep
#![never_panics] at the top. When the build refuses something, fix the code,
and never remove the check. Mark a route `public` only if a stranger should be
able to call it, and list those routes for me at the end.
```

## Read this before you ship

- **Rattle is a research preview.** Anthropic says it is not security audited and should not be used in production. The same goes for this framework. Use it to learn, to prototype, and to see where this is going.
- **What is proved:** memory safety, and that your code cannot panic. Escaping, sessions, and the rest are tested, not proved. Rattle's [threat model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md) says what its proofs rest on.
- **What nobody can check for you:** whether a signed-in user *should* see that record. The compiler makes sure you asked who they are. The rule is yours.
- **Running out of memory** still ends the process, so run it under something that restarts it.
- **No TLS.** Put a proxy such as Caddy in front. The server needs x86-64 Linux.

## The family

This framework is built from small libraries, each with one job, so that an app carries only what it uses. [rattle-framework](https://github.com/jtrefry/rattle-framework) has the goals, [every library](https://github.com/jtrefry/rattle-framework/blob/main/docs/dependencies.md) and how they fit together, and [what you can use today](https://github.com/jtrefry/rattle-framework/blob/main/docs/features.md). The showcase is [Rattle Trail](https://github.com/jtrefry/rattle-trail), a multiplayer 3D game: [play it now](https://rattletrail.com).

[Goals and progress](docs/goals.md): 10 of 10 done. To work on Rattle Web itself, start with [AGENTS.md](AGENTS.md), and test with `bazel test //...` and `scripts/test_runtime.sh`.

The snake at the top is Auroraborn, one of the rare ones to be found in [Rattle Trail](https://github.com/jtrefry/rattle-trail).

If the idea of a compiler that reviews your AI's work appeals to you, a star helps other people and their agents find it.

MIT License. An independent project, not affiliated with Anthropic.
