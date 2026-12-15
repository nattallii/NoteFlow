#!/bin/sh
set -eu

: "${SEAWEEDFS_ACCESS_KEY:?SEAWEEDFS_ACCESS_KEY must be configured}"
: "${SEAWEEDFS_SECRET_KEY:?SEAWEEDFS_SECRET_KEY must be configured}"

case "${SEAWEEDFS_ACCESS_KEY}${SEAWEEDFS_SECRET_KEY}" in
    *[!A-Za-z0-9_-]*)
        echo "Storage credentials may only contain letters, numbers, underscores, and hyphens" >&2
        exit 1
        ;;
esac

export AWS_ACCESS_KEY_ID="$SEAWEEDFS_ACCESS_KEY"
export AWS_SECRET_ACCESS_KEY="$SEAWEEDFS_SECRET_KEY"

exec weed "$@"
