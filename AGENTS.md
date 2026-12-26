# Agent notes

- **Before you change anything, read the [framework goals](https://github.com/jtrefry/rattle-framework/blob/main/docs/goals.md) and [how the libraries fit together](https://github.com/jtrefry/rattle-framework/blob/main/docs/dependencies.md).** If a change works against them, stop and raise it. The [rules for every library](https://github.com/jtrefry/rattle-framework/blob/main/AGENTS.md) are there too.
- This repo is a generic web framework. Never add app-specific pages, routes, or records. Those belong in the app's own repo.
- Develop on the Linux VM. Build and run there.
- Work on a branch. Commit and push only when asked.
- One change at a time. Leave a working framework.
- Put a feature in the library that owns it: HTTP pieces in `rattle-http`, extractors in `rattle-axum`, page types here.
- Make each change as fast and lean as it can be: one buffer per response, few copies, work done once at startup rather than per request.
- Secure by default. The unsafe path needs a named, searchable call.
- Keep the library and the examples proved, and never able to panic. Only the test modules go unproved: they are named in `unproved_tests`, and the test rule alone says `proved = False`.
- Use the Rust dialect and Bazel. Start each file with `SPDX-License-Identifier: MIT`. Put no copyright notice of our own on anything, and keep every notice of an outside project.
- Write unit tests and integration tests. A change is done when `bazel test //...` passes.
- When a goal is done, update the count, percent, and checklist in `docs/goals.md`.
- `README.md` is for people and agents choosing a framework. Every claim in it must be true of `main`, and its program is `examples/hello`, which CI builds. Update `llms.txt` with it.
- Local Bazel builds use sibling clones under the parent folder. Publish with a git tag.
