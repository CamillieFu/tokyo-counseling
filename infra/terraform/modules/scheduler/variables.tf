variable "name" {
  description = "Prefix for resource names."
  type        = string
}

variable "vpc_id" {
  type = string
}

variable "vpc_cidr_block" {
  description = "The jobs reach Postgres and the AWS interface endpoints inside the VPC, and nothing outside it."
  type        = string
}

variable "private_subnet_ids" {
  description = "Where the job tasks run."
  type        = list(string)
}

variable "cluster_arn" {
  description = "The app's ECS cluster; the jobs run in it as one-off tasks."
  type        = string
}

variable "repository_url" {
  description = "The app's ECR repository: the jobs run from the same image (05 §3)."
  type        = string
}

variable "image_tag" {
  description = "The image to run; set by the deploy job, which registers new revisions of the jobs family too."
  type        = string
  default     = "bootstrap"
}

variable "secret_arns" {
  description = "Only the secrets the jobs read (DATABASE_URL, SUBJECT_HASH_KEY), by environment variable name."
  type        = map(string)
}

variable "kms_key_arn" {
  description = "The data key: the secrets above and the dead-letter queue."
  type        = string
}

variable "logs_kms_key_arn" {
  type = string
}

variable "alarm_topic_arn" {
  description = "Where a failed job or a run that never started is reported."
  type        = string
}

variable "jobs" {
  description = <<-EOT
    The scheduled jobs (06 §1) by name, as EventBridge Scheduler expressions in Japan time. Each slice
    that stores something adds the job that deletes it on time (07), so the privacy policy's promises are
    enforced from the day the data exists.
  EOT
  type        = map(string)
  default = {
    "purge-sessions"       = "rate(1 hour)"
    "purge-spend-slots"    = "cron(10 3 * * ? *)"
    "auto-delete-inactive" = "cron(20 3 * * ? *)"
  }
  validation {
    condition     = alltrue([for job in keys(var.jobs) : can(regex("^[a-z][a-z-]*$", job))])
    error_message = "Job names are lower-case words joined by hyphens, as jobs/run.ts names them."
  }
}
