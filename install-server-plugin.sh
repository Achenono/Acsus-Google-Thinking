#!/usr/bin/env sh
set -eu
case "$0" in
    */*) script_base=${0%/*} ;;
    *) script_base=. ;;
esac
script_dir="$(CDPATH= cd -- "$script_base" && pwd)"
exec node "$script_dir/dist/install.mjs" "$@"
