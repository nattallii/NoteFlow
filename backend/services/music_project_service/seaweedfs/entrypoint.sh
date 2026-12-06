#!/bin/sh
set -eu

: "${MINIO_ACCESS_KEY:?MINIO_ACCESS_KEY must be configured}"
: "${MINIO_SECRET_KEY:?MINIO_SECRET_KEY must be configured}"

case "${MINIO_ACCESS_KEY}${MINIO_SECRET_KEY}" in
    *[!A-Za-z0-9_-]*)
        echo "Storage credentials may only contain letters, numbers, underscores, and hyphens" >&2
        exit 1
        ;;
esac

export AWS_ACCESS_KEY_ID="$MINIO_ACCESS_KEY"
export AWS_SECRET_ACCESS_KEY="$MINIO_SECRET_KEY"

exec weed "$@"
