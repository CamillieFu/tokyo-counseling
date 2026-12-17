variable "name" {
  description = "Prefix for resource names."
  type        = string
}

variable "app_log_group_name" {
  type = string
}

variable "alb_arn_suffix" {
  type = string
}

variable "target_group_arn_suffix" {
  type = string
}

variable "alarm_emails" {
  description = "Who is told when an alarm fires (each confirms the subscription by email)."
  type        = list(string)
  default     = []
}

variable "refusals_per_hour_alarm" {
  type    = number
  default = 20
}

variable "kms_key_arn" {
  description = "The logs key, which also encrypts the alarm topic."
  type        = string
}
