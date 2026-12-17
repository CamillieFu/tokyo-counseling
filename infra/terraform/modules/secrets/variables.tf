variable "name" {
  description = "Prefix for resource names."
  type        = string
}

variable "app_secret_names" {
  description = "Secrets the app reads at start, each exposed to it as an environment variable of the same name."
  type        = list(string)
  default = [
    "ANTHROPIC_API_KEY",
    "TOKEN_SIGNING_KEYS",
    "RATE_LIMIT_HASH_KEY",
    "SUBJECT_HASH_KEY",
    "DATABASE_URL",
  ]
}
