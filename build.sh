#!/bin/sh
# Builds the website into dist/ (Cloudflare build command: sh build.sh, output directory: dist).
# Copies static assets and vendored lab kit scripts, then tools/build-site.mjs generates all pages,
# data downloads, sitemap.xml and llms.txt from data/programs/.
set -e
rm -rf dist
mkdir -p dist/vendor
cp site/app.js site/prompt-builder.js site/notices.js site/sorter.js site/state-prompt.js site/directory.js site/style.css robots.txt _headers _redirects dist/
cp site/vendor/ai-copy.js site/vendor/url-state.js dist/vendor/
node tools/build-site.mjs dist
