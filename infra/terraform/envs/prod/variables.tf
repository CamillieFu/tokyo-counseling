variable "domain_name" {
  description = "The site's domain, e.g. hidamari.example.jp."
  type        = string
}

variable "hosted_zone_id" {
  description = "The Route 53 zone for the domain."
  type        = string
}

variable "origin_verify_secret" {
  description = "CloudFront's secret header for the load balancer. Generated outside Terraform, passed in from Secrets Manager (TF_VAR_origin_verify_secret); never in a file."
  type        = string
  sensitive   = true
}

variable "origin_verify_next_secret" {
  description = "During a rotation only: the next header value (TF_VAR_origin_verify_next_secret)."
  type        = string
  sensitive   = true
  default     = ""
}

variable "monthly_ai_budget_usd" {
  description = "B, the monthly AI budget (06 §8). The design's figure is 500."
  type        = number
  default     = 500
}

variable "max_tasks" {
  description = "The most app tasks autoscaling may run; the spending ceiling counts twice this for deploys."
  type        = number
  default     = 3
}

variable "alarm_emails" {
  type    = list(string)
  default = []
}
