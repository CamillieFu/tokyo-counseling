output "postgres_endpoint" {
  value = aws_db_instance.postgres.address
}

output "postgres_master_secret_arn" {
  description = "The master password RDS manages in Secrets Manager; for operators and migrations, not the app."
  value       = aws_db_instance.postgres.master_user_secret[0].secret_arn
}

output "valkey_url" {
  description = "TLS (rediss://) to the primary; the environment guard refuses anything else in production."
  value       = "rediss://${aws_elasticache_replication_group.valkey.primary_endpoint_address}:6379"
}

output "valkey_replication_group_arn" {
  value = aws_elasticache_replication_group.valkey.arn
}

output "valkey_user_arn" {
  value = aws_elasticache_user.app.arn
}
