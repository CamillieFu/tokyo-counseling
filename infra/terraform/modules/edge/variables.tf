variable "name" {
  description = "Prefix for resource names."
  type        = string
}

variable "domain_name" {
  description = "The site's domain, e.g. hidamari.example.jp; the origin is origin.<domain>."
  type        = string
}

variable "hosted_zone_id" {
  description = "The Route 53 zone for the domain."
  type        = string
}

variable "alb_dns_name" {
  type = string
}

variable "alb_zone_id" {
  type = string
}

variable "origin_verify_secret" {
  description = "The header value CloudFront adds to every request; generated outside Terraform."
  type        = string
  sensitive   = true
}

variable "waf_rate_limit_per_5_min" {
  description = "Requests per address per 5 minutes before WAF blocks: well above the app's own limits."
  type        = number
  default     = 2000
}
