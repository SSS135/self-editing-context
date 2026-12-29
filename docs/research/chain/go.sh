#!/usr/bin/env bash
# go.sh <script.py> [arguments]: runs a script of this folder in isolated mode with this folder importable
d="$(cd "$(dirname "$0")" && pwd -W)"; s="$1"; shift; cd "$d" && exec uv run --no-project python -I -u -X utf8 -c "import sys,runpy;sys.path.insert(0,sys.argv[1]);sys.argv=sys.argv[2:];runpy.run_path(sys.path[0]+'/'+sys.argv[0],run_name='__main__')" "$d" "$s" "$@"
