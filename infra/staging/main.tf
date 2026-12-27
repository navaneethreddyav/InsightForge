data "aws_partition" "current" {}

resource "terraform_data" "billing_authorization" {
  lifecycle {
    precondition {
      condition     = var.authorize_metered_aws
      error_message = "Cloud staging is disabled under the project's $0 budget. Use infra/local instead."
    }
  }
}

resource "aws_cognito_user_pool" "staging" {
  depends_on               = [terraform_data.billing_authorization]
  name                     = "${var.resource_prefix}-users"
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  deletion_protection      = "ACTIVE"
  user_pool_tier           = "ESSENTIALS"

  admin_create_user_config {
    allow_admin_create_user_only = true
  }

  username_configuration {
    case_sensitive = false
  }

  password_policy {
    minimum_length                   = 14
    require_lowercase                = true
    require_numbers                  = true
    require_symbols                  = true
    require_uppercase                = true
    temporary_password_validity_days = 1
  }
}

resource "aws_cognito_user_pool_domain" "staging" {
  domain       = var.resource_prefix
  user_pool_id = aws_cognito_user_pool.staging.id
}

resource "aws_cognito_user_pool_client" "staging" {
  name                                 = "insightforge-staging-web"
  user_pool_id                         = aws_cognito_user_pool.staging.id
  generate_secret                      = true
  prevent_user_existence_errors        = "ENABLED"
  enable_token_revocation              = true
  allowed_oauth_flows_user_pool_client = true
  allowed_oauth_flows                  = ["code"]
  allowed_oauth_scopes                 = ["openid", "email"]
  supported_identity_providers         = ["COGNITO"]
  callback_urls                        = ["${var.app_origin}/api/v1/auth/callback"]
  logout_urls                          = [var.app_origin]
  read_attributes                      = ["email", "email_verified"]
  write_attributes                     = ["email"]
}

resource "aws_secretsmanager_secret" "oidc_client" {
  depends_on              = [terraform_data.billing_authorization]
  name                    = "${var.resource_prefix}/oidc-client-secret"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "oidc_client" {
  secret_id     = aws_secretsmanager_secret.oidc_client.id
  secret_string = aws_cognito_user_pool_client.staging.client_secret
}

resource "aws_s3_bucket" "reports" {
  bucket     = "${var.resource_prefix}-reports"
  depends_on = [terraform_data.billing_authorization]

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_public_access_block" "reports" {
  bucket                  = aws_s3_bucket.reports.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "reports" {
  bucket = aws_s3_bucket.reports.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_versioning" "reports" {
  bucket = aws_s3_bucket.reports.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "reports" {
  bucket = aws_s3_bucket.reports.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

data "aws_iam_policy_document" "tls_only" {
  statement {
    sid       = "DenyUnencryptedTransport"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.reports.arn, "${aws_s3_bucket.reports.arn}/*"]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "reports" {
  bucket     = aws_s3_bucket.reports.id
  policy     = data.aws_iam_policy_document.tls_only.json
  depends_on = [aws_s3_bucket_public_access_block.reports]
}

resource "aws_s3_bucket_lifecycle_configuration" "smoke_fixtures" {
  bucket     = aws_s3_bucket.reports.id
  depends_on = [aws_s3_bucket_versioning.reports]

  rule {
    id     = "expire-smoke-fixtures"
    status = "Enabled"
    filter {
      prefix = "staging-probe/"
    }
    expiration {
      days = 1
    }
    noncurrent_version_expiration {
      noncurrent_days = 1
    }
  }
}

output "oidc_issuer" {
  value = "https://cognito-idp.${var.aws_region}.${data.aws_partition.current.dns_suffix}/${aws_cognito_user_pool.staging.id}"
}

output "oidc_client_id" {
  value = aws_cognito_user_pool_client.staging.id
}

output "oidc_client_secret_arn" {
  value = aws_secretsmanager_secret.oidc_client.arn
}

output "report_bucket" {
  value = aws_s3_bucket.reports.id
}

output "cognito_pool_id" {
  value = aws_cognito_user_pool.staging.id
}
