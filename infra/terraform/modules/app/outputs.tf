output "security_group_id" {
  description = "The app tasks' security group, the only client the data stores admit."
  value       = aws_security_group.app.id
}

output "alb_dns_name" {
  value = aws_lb.main.dns_name
}

output "alb_zone_id" {
  value = aws_lb.main.zone_id
}

output "alb_arn_suffix" {
  value = aws_lb.main.arn_suffix
}

output "target_group_arn_suffix" {
  value = aws_lb_target_group.app.arn_suffix
}

output "log_group_name" {
  value = aws_cloudwatch_log_group.app.name
}

output "ecr_repository_url" {
  value = aws_ecr_repository.app.repository_url
}

output "cluster_name" {
  value = aws_ecs_cluster.main.name
}

output "image_tag_parameter" {
  description = "The SSM parameter holding the deployed image tag (its id, so a reader waits until it exists)."
  value       = aws_ssm_parameter.image_tag.id
}

output "cluster_arn" {
  description = "For the scheduled jobs, which run in the same cluster."
  value       = aws_ecs_cluster.main.arn
}

output "service_name" {
  value = aws_ecs_service.app.name
}
