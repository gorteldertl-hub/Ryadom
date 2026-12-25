#!/usr/bin/env bash
set -euo pipefail
project=ryadom-6340a
number=979959220999
pool=ryadom-hosting
sa="$pool@$project.iam.gserviceaccount.com"
gc() { gcloud --quiet --project="$project" "$@"; }
[[ "$(gc projects describe "$project" --format='value(projectNumber)')" == "$number" ]] || exit 1
gc services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com
gc iam service-accounts describe "$sa" >/dev/null 2>&1 || gc iam service-accounts create "$pool" --display-name='Ryadom Hosting'
gc iam workload-identity-pools describe "$pool" --location=global >/dev/null 2>&1 || gc iam workload-identity-pools create "$pool" --location=global
condition="assertion.repository_id=='1511001423' && assertion.repository_owner_id=='373406059' && assertion.ref=='refs/heads/main' && assertion.workflow_ref=='gorteldertl-hub/Ryadom/.github/workflows/hosting.yml@refs/heads/main' && assertion.event_name in ['push','workflow_dispatch']"
if ! gc iam workload-identity-pools providers describe github --location=global --workload-identity-pool="$pool" >/dev/null 2>&1; then
  gc iam workload-identity-pools providers create-oidc github --location=global --workload-identity-pool="$pool" \
    --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id' \
    --attribute-condition="$condition"
fi
gc iam service-accounts add-iam-policy-binding "$sa" --role=roles/iam.workloadIdentityUser \
 --member="principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$pool/attribute.repository_id/1511001423" --format=none
gc projects add-iam-policy-binding "$project" --member="serviceAccount:$sa" --role=roles/firebasehosting.admin --condition=None --format=none
echo 'Ryadom Hosting IAM OK'
