#!/bin/sh
# Builds the website into dist/ (Cloudflare build command: sh build.sh, output directory: dist).
# Copies only what the site serves, then tools/build-site.mjs writes the pages, the data downloads, the
# calculator's text, sitemap.xml and llms.txt. The iPhone app's rules data (BenefitsKit Resources) is copied, not
# duplicated in the repo.
set -e
rm -rf dist
mkdir -p dist/rules dist/vendor
cp site/app.js site/directory.js site/style.css robots.txt _headers dist/
cp site/vendor/ai-copy.js dist/vendor/
cp rules/*.js dist/rules/
node tools/build-site.mjs dist
