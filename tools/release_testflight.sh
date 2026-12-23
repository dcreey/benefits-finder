#!/bin/bash
# Archive, export and upload one TestFlight build of Benefits Finder.
#
#   ASC_KEY_ID=...  ASC_ISSUER_ID=...  tools/release_testflight.sh
#
# The App Store Connect API key file must be in ~/.appstoreconnect/private_keys/AuthKey_<ASC_KEY_ID>.p8 (altool finds it there). The key ID and
# issuer ID come only from the environment; never commit them. Raise CURRENT_PROJECT_VERSION in project.yml first: Apple rejects a repeated
# build number.
#
# It refuses to run with uncommitted changes, or when HEAD isn't the pushed main: the AGPL asks that the source of every build we hand out is
# public, so only a commit that is on GitHub is uploaded.
set -euo pipefail
: "${ASC_KEY_ID:?set ASC_KEY_ID}"; : "${ASC_ISSUER_ID:?set ASC_ISSUER_ID}"
TEAM="${TEAM_ID:-C84MKW6B2K}"
cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain)" ]; then echo "Refusing: the working tree has uncommitted changes." >&2; exit 1; fi
[ "$(git rev-parse --abbrev-ref HEAD)" = main ] || { echo "Refusing: not on main." >&2; exit 1; }
git fetch --quiet origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || { echo "Refusing: main isn't pushed (HEAD != origin/main)." >&2; exit 1; }

OUT="$(mktemp -d)"
# The API key also signs in for provisioning, so the bundle ID and its profile are made without an Xcode account.
AUTH=(-authenticationKeyPath "$HOME/.appstoreconnect/private_keys/AuthKey_${ASC_KEY_ID}.p8" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
swift test --package-path BenefitsKit
xcodegen generate
xcodebuild archive -project BenefitsFinder.xcodeproj -scheme BenefitsFinder -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$OUT/BenefitsFinder.xcarchive" -allowProvisioningUpdates "${AUTH[@]}"
# manageAppVersionAndBuildNumber off: otherwise the export may raise the build number past project.yml's, and the uploaded build wouldn't match
# the commit.
cat > "$OUT/Export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string><key>destination</key><string>export</string>
<key>teamID</key><string>$TEAM</string><key>signingStyle</key><string>automatic</string>
<key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$OUT/BenefitsFinder.xcarchive" -exportOptionsPlist "$OUT/Export.plist" -exportPath "$OUT/ipa" \
  -allowProvisioningUpdates "${AUTH[@]}"
xcrun altool --upload-app -f "$OUT/ipa/BenefitsFinder.ipa" -t ios --apiKey "$ASC_KEY_ID" --apiIssuer "$ASC_ISSUER_ID"
echo "Uploaded $(git rev-parse --short HEAD) from $OUT"
