#!/bin/bash
# Native releases and isolated desktop tests share the same module set.
set -euo pipefail
project="$(cd "$(dirname "$0")/../.." && pwd)"
modules=()
for file in "$project"/database/*.mjs; do
  case "${file##*/}" in
    preview-server.mjs|*-fixture.mjs) continue ;;
  esac
  modules+=("$file")
done
install -m 644 "${modules[@]}" "$1/"
