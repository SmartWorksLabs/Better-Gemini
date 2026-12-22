#!/bin/sh
# Zip the Chrome Web Store extension: dist/hide-chat-bar-<version>.zip
# Run from the repository root: scripts/package.sh
set -e
cd "$(dirname "$0")/.."
mkdir -p dist
folder=hide-chat-bar
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$folder/manifest.json")
out="dist/$folder-$version.zip"
rm -f "$out"
(cd "$folder" && zip -qr "../$out" . -x 'test/*' 'store/*' 'icons/logo-updated.png' '*.md' '.DS_Store')
echo "$out"
