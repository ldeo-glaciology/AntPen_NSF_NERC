#!/usr/bin/env bash
# Upload the built Flask site to the AntPen data-share bucket and refresh the CloudFront cache.
#
#   code/flask_site/publish.sh            # upload changes
#   code/flask_site/publish.sh --dryrun   # list what would be uploaded
#
# The bucket is private; CloudFront serves it at https://dbf73v5lztbti.cloudfront.net/<key>
# (infra/data-share.yaml). If the AWS login has expired: aws login --profile jkingslake
set -euo pipefail

SITE="${FLASK_SITE_OUT:-$HOME/Documents/data/FRAM_flask_site}"
BUCKET="s3://antpen-data-share-374525045086"
PREFIX="fram-flask"
DISTRIBUTION="E2F58GSIEOXH74"
PROFILE="${AWS_PROFILE:-jkingslake}"
AWS="$(command -v aws || echo "$HOME/.local/bin/aws")"

[ -f "$SITE/index.html" ] || { echo "No site at $SITE; run code/flask_site/build/build_all.py first" >&2; exit 1; }

# Symlinked originals (camera photos, PGC DEMs, the timelapse) are followed and uploaded as files.
# The page code and the indexes keep their names between builds, so browsers must revalidate them
# (no-cache); the data files can be cached as usual.
CHANGING=(--exclude "*" --include "index.html" --include "css/*" --include "js/*" --include "assets/*"
          --include "data/manifest.json" --include "data/*/index.json" --include "data/*/*.json.gz"
          --include "data/dem/*.json")
"$AWS" s3 sync "$SITE" "$BUCKET/$PREFIX" --profile "$PROFILE" --follow-symlinks \
  --exclude "*.DS_Store" --exclude "*.aux.xml" --exclude "index.html" --exclude "css/*" --exclude "js/*" \
  --exclude "assets/*" --exclude "data/manifest.json" --exclude "data/*/index.json" --exclude "data/*/*.json.gz" \
  --exclude "data/dem/*.json" "$@"
# (cp, not sync, so every one of these small files gets the header even if unchanged)
"$AWS" s3 cp "$SITE" "$BUCKET/$PREFIX" --recursive --profile "$PROFILE" "${CHANGING[@]}" --cache-control "no-cache" "$@"

if [[ " $* " != *" --dryrun "* ]]; then
  # Page code and indexes keep their names between builds, so clear CloudFront's 24 h cache
  "$AWS" cloudfront create-invalidation --distribution-id "$DISTRIBUTION" --paths "/$PREFIX/*" \
    --profile "$PROFILE" --query "Invalidation.Status" --output text
  echo "Published: https://dbf73v5lztbti.cloudfront.net/$PREFIX/index.html"
fi
