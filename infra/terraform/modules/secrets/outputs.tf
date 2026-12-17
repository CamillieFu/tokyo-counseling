output "data_key_arn" {
  value = aws_kms_key.data.arn
}

output "logs_key_arn" {
  value = aws_kms_key.logs.arn
}

output "app_secret_arns" {
  description = "Secret ARN by environment variable name."
  value       = { for name, secret in aws_secretsmanager_secret.app : name => secret.arn }
}
