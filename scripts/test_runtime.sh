#!/bin/bash
# Copyright 2026 James Trefry
# SPDX-License-Identifier: MIT
#
# Test the browser runtime in jsdom. Needs Node 20 or later.
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
(cd "$work" && npm init -y >/dev/null && npm install --silent --no-audit --no-fund jsdom@25.0.1 >/dev/null)
cp scripts/test_runtime.mjs "$work/"
mkdir -p "$work/src" && cp src/runtime.rt "$work/src/"
mkdir -p "$work/scripts" && mv "$work/test_runtime.mjs" "$work/scripts/"
node "$work/scripts/test_runtime.mjs"
