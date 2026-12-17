variable "name" {
  description = "Prefix for resource names."
  type        = string
}

variable "vpc_id" {
  type = string
}

variable "vpc_cidr_block" {
  description = "For the app's outbound rules to the data stores."
  type        = string
}

variable "public_subnet_ids" {
  description = "For the load balancer."
  type        = list(string)
}

variable "private_subnet_ids" {
  description = "For the app tasks."
  type        = list(string)
}

variable "kms_key_arn" {
  description = "The data key: ECR, secrets and the app's envelope encryption."
  type        = string
}

variable "logs_kms_key_arn" {
  type = string
}

variable "certificate_arn" {
  description = "A regional ACM certificate for the origin domain CloudFront connects to."
  type        = string
}

variable "origin_verify_secret" {
  description = "The header value CloudFront adds to every request; generated outside Terraform."
  type        = string
  sensitive   = true
}

variable "origin_verify_next_secret" {
  description = "During a rotation only: the next header value, accepted alongside the current one."
  type        = string
  sensitive   = true
  default     = ""
}

variable "secret_arns" {
  description = "Secrets Manager ARNs by environment variable name."
  type        = map(string)
}

variable "valkey_url" {
  type = string
}

variable "valkey_replication_group_arn" {
  type = string
}

variable "valkey_user_arn" {
  type = string
}

variable "public_origin" {
  description = "The site's origin, e.g. https://hidamari.example.jp, for the Origin check (03 §1)."
  type        = string
}

variable "image_tag" {
  description = "The image to run; set by the deploy job."
  type        = string
  default     = "bootstrap"
}

variable "monthly_ai_budget_usd" {
  description = "B in the daily budget D = 1.5 × B / 30 / T (06 §8)."
  type        = number
}

variable "min_tasks" {
  description = "Never fewer than two: one per availability zone."
  type        = number
  default     = 2
  validation {
    condition     = var.min_tasks >= 2
    error_message = "At least two tasks, one per availability zone."
  }
}

variable "max_tasks" {
  type    = number
  default = 6
}

variable "requests_per_task" {
  description = "Target requests per task per minute for autoscaling."
  type        = number
  default     = 300
}

variable "task_cpu" {
  type    = number
  default = 512
}

variable "task_memory" {
  type    = number
  default = 1024
}

variable "chat_model" {
  type    = string
  default = "claude-sonnet-5-5"
}

variable "classifier_model" {
  type    = string
  default = "claude-haiku-5-5"
}

variable "anthropic_attempts_per_min" {
  description = "Per task; at least 20 (the app refuses less)."
  type        = number
  default     = 120
}

variable "anthropic_max_concurrent" {
  description = "Per task; at least 3 (the app refuses less)."
  type        = number
  default     = 50
}
