#!/bin/sh
set -eu

app=$1/Contents/Resources/app
view=$app/views/framebook
modules=$app/node_modules/@napi-rs
native=$modules/canvas-darwin-arm64/skia.darwin-arm64.node

for asset in index.html index.js styles.css; do
    if [ ! -s "$view/$asset" ]; then
        printf 'Missing Framebook resource %s\n' "$asset" >&2
        exit 1
    fi
done
cmp src/view/framebook.html "$view/index.html"
cmp vendor/framebook/frontend/styles.css "$view/styles.css"
cmp legal/runtime/canvas.LICENSE "$modules/canvas/LICENSE"
cmp node_modules/@napi-rs/canvas/index.js "$modules/canvas/index.js"
cmp node_modules/@napi-rs/canvas-darwin-arm64/skia.darwin-arm64.node "$native"
/usr/bin/lipo -verify_arch arm64 "$native"
/usr/bin/codesign --force --sign - "$native"
/usr/bin/codesign --verify --strict "$native"
