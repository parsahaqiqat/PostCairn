#!/bin/sh
set -eu

secrets=/run/secrets/postcairn
export MC_CONFIG_DIR=/tmp/mc
export MC_HOST_objects="http://postcairn-root:$(cat "$secrets/objects/root-password")@minio:9000"
export MC_HOST_mail="http://postcairn-mail:$(cat "$secrets/mail/s3-password")@minio:9000"

attempt=0
until mc ls objects >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 45 ]; then
    echo 'Cannot authenticate to the private MinIO service.' >&2
    exit 1
  fi
  sleep 1
done

run() {
  if ! "$@" >/dev/null 2>&1; then
    echo 'MinIO bucket or access configuration failed.' >&2
    exit 1
  fi
}

run mc mb --ignore-existing objects/postcairn-mail
run mc anonymous set none objects/postcairn-mail
run mc admin policy create objects postcairn-blobs /postcairn/infra/scripts/object-policy.json
if ! mc ls mail/postcairn-mail >/dev/null 2>&1; then
  # Repair missing provisioning. A changed password on an existing account is a restore error.
  if mc admin user info objects postcairn-mail >/dev/null 2>&1; then
    run mc admin policy attach objects postcairn-blobs --user postcairn-mail
  else
    run mc admin user add objects postcairn-mail "$(cat "$secrets/mail/s3-password")"
    run mc admin policy attach objects postcairn-blobs --user postcairn-mail
  fi
fi
run mc ls mail/postcairn-mail
echo 'Private mail object storage verified.'
