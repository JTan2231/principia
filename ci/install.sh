#!/bin/sh
set -eu

usage() {
    printf '%s\n' 'Usage: ci/install.sh [--applications-dir PATH]' \
        'Install the signed app from bun run build (default: ~/Applications).'
}

case "$#" in
    0) applications_dir=${HOME:?Set HOME to your home directory}/Applications ;;
    1)
        case "$1" in
            -h|--help) usage; exit 0 ;;
            *) usage >&2; exit 2 ;;
        esac
        ;;
    2)
        if [ "$1" != --applications-dir ] || [ -z "$2" ]; then
            usage >&2
            exit 2
        fi
        applications_dir=$2
        ;;
    *) usage >&2; exit 2 ;;
esac

case "$applications_dir" in
    /*) ;;
    *) applications_dir=$PWD/$applications_dir ;;
esac
repo=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P)
app=$repo/build/dev-macos-arm64/Principia-dev.app
if [ ! -d "$app" ]; then
    printf 'Build the signed app first: %s\n' "$app" >&2
    exit 1
fi

destination=$applications_dir/Principia.app
identifier=dev.principia.chat
mkdir -p "$applications_dir"
staging=$(mktemp -d "$applications_dir/.principia-install.XXXXXX")
trap 'rm -rf -- "$staging"' 0
trap 'exit 1' HUP INT TERM
staged_app=$staging/Principia.app

ditto --clone "$app" "$staged_app"
codesign --verify --deep --strict -R="identifier \"$identifier\"" "$staged_app"
"$repo/scripts/verify-telete.sh" "$staged_app/Contents/Resources/app/telete"
if [ ! -x "$staged_app/Contents/MacOS/launcher" ]; then
    printf '%s\n' 'The signed app is missing an executable launcher.' >&2
    exit 1
fi

replace=no
if [ -e "$destination" ] || [ -L "$destination" ]; then
    if [ -L "$destination" ] ||
        [ "$(plutil -extract CFBundleIdentifier raw "$destination/Contents/Info.plist")" != "$identifier" ]; then
        printf 'Expected an existing Principia app at %s.\n' "$destination" >&2
        exit 1
    fi
    replace=yes
fi

# Exchange the app directories in one step so the previous app stays available
# until the verified replacement is ready. Both paths share a filesystem.
python3 - "$staged_app" "$destination" "$replace" <<'PY'
import ctypes
import os
import sys

RENAME_SWAP = 0x00000002
RENAME_EXCL = 0x00000004
source, destination, replace = sys.argv[1:]
rename = ctypes.CDLL(None, use_errno=True).renamex_np
rename.argtypes = (ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint)
rename.restype = ctypes.c_int
flags = RENAME_SWAP if replace == "yes" else RENAME_EXCL
if rename(os.fsencode(source), os.fsencode(destination), flags) != 0:
    sys.exit(f"Could not install {destination}: {os.strerror(ctypes.get_errno())}")
PY

printf 'Installed Principia at %s\n' "$destination"
