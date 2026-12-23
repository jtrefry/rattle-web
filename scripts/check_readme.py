#!/usr/bin/env python3
# Copyright 2026 James Trefry
# SPDX-License-Identifier: MIT
"""Check that README.md's first program is the one that Bazel builds."""

import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
example = root / "examples/hello/main.rt"
shown = re.search(r"```rust\n(#!\[dialect.*?)```", (root / "README.md").read_text(), re.S)
built = example.read_text()
if not shown or shown.group(1) != built[built.index("#![dialect"):]:
    sys.exit(f"README.md and {example.relative_to(root)} differ")
print("README.md shows the program that is built")
