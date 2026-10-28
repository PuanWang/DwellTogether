#!/bin/sh
set -eu
umask 077
mkdir -p /var/backups/dwelltogether
stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup_file="/var/backups/dwelltogether/${stamp}.dump"
runuser -u postgres -- pg_dump --format=custom dwelltogether > "${backup_file}.partial"
mv "${backup_file}.partial" "$backup_file"
find /var/backups/dwelltogether -maxdepth 1 -type f -name '*.dump' -mtime +14 -delete
