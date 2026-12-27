variable "aws_region" {
  description = "Staging AWS region. Mumbai is the blueprint default."
  type        = string
  default     = "ap-south-1"
}

variable "authorize_metered_aws" {
  description = "Enable only after the project owner authorizes metered AWS resources."
  type        = bool
  default     = false
}

variable "staging_account_id" {
  description = "AWS account explicitly selected for synthetic staging data."
  type        = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.staging_account_id))
    error_message = "Use the 12-digit staging AWS account ID."
  }
}

variable "resource_prefix" {
  description = "Globally unique name prefix for the staging bucket and hosted Cognito UI."
  type        = string
  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]{6,36}[a-z0-9])$", var.resource_prefix))
    error_message = "Use 8–38 lowercase letters, digits and hyphens."
  }
}

variable "app_origin" {
  description = "The exact staging app origin. Loopback is allowed for hosted integration smoke tests."
  type        = string
  validation {
    condition     = can(regex("^(https://[a-zA-Z0-9.-]+(:[0-9]+)?|http://localhost:[0-9]+)$", var.app_origin))
    error_message = "Use an HTTPS staging origin or an http://localhost:<port> origin without a path."
  }
}
