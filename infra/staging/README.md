# Hosted integration staging

The current $0 budget uses [local staging](../local/README.md). The hosted Terraform configuration and hosted smoke command default to disabled.

This module provisions the blueprint’s Cognito and private S3 integration services in the selected staging AWS account. Use synthetic data. Mumbai is the default region. The module uses the existing Node/Express OIDC callback and AWS SDK artifact adapter.

## 1. AWS identity and state

Run Terraform with a staging operator identity. The AWS provider compares the actual account against `staging_account_id`. Use an existing encrypted S3 state bucket restricted to staging operators, with versioning and lockfile support. Terraform manages a confidential Cognito client, so treat its state and saved plans as sensitive. The client secret is also written to Secrets Manager. The module outputs only the secret reference.

Initialize the backend using the staging state bucket, key and region. Review the plan against the authenticated AWS account and apply it in that account.

```sh
terraform init -backend-config="bucket=<state-bucket>" -backend-config="key=insightforge/staging/identity-artifacts.tfstate" -backend-config="region=<state-region>"
terraform plan -out=staging.tfplan
terraform apply staging.tfplan
```

The input `app_origin` is the exact application origin. For a hosted-service smoke run from an isolated local backend, Cognito can register an HTTP localhost callback. Use a staging HTTPS origin for a deployed API. The module provisions the identity and artifact services only. The remaining hosted runtime uses the blueprint’s ECS Fargate, RDS PostgreSQL and approved Temporal deployment.

## 2. Cognito round trip

Provide `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and `APP_ORIGIN` to the staging API using the module outputs and the referenced secret. Apply the PostgreSQL migrations and run the staging API. Use an authorised synthetic test identity with verified email in the staging pool. Start sign-in at `/api/v1/auth/login`, complete the Cognito hosted sign-in, check `/api/v1/me`, then sign out and confirm that a session-protected route rejects the old session.

## 3. Hosted S3

Expose `AWS_REGION`, `S3_REPORT_BUCKET` and `STAGING_AWS_ACCOUNT_ID` to verification. The worker role should write scoped artifact objects, the API role should only read them, and the staging verification role should be able to inspect public access blocks and create, read and delete fixture versions under `staging-probe/`. The smoke check verifies public access blocks, a checksum-backed write and read, and anonymous denial. The bucket lifecycle also expires smoke fixtures.

## 4. Approved external connectors and reviewer

Use the approved Brave, Tavily and Anthropic accounts. Supply their keys through the same staging secret delivery mechanism. The settings are `BRAVE_SEARCH_API_KEY`, `TAVILY_API_KEY`, `ANTHROPIC_API_KEY` and `ANTHROPIC_REVIEW_MODEL`. Existing approval switches in the worker guard discovery and independent review. Run `npm run verify:staging` from `backend` to test Cognito discovery, S3, both searches individually and the structured reviewer request. Then run the full staging worker against a synthetic research job and verify the tenant-scoped PDF download.

The verification command emits only pass/fail summaries. Hosted Cognito login still requires the browser round trip in step 2. Use separate deploy, worker and API credentials and keep service credentials out of repository files.

[OIDC app client reference](https://registry.terraform.io/providers/hashicorp/aws/6.37.0/docs/resources/cognito_user_pool_client) · [S3 checksum verification](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/s3-checksums.html)
