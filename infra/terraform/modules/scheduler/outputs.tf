output "security_group_id" {
  description = "The job tasks' security group: the data module admits it to Postgres (and not to Valkey)."
  value       = aws_security_group.jobs.id
}

output "task_definition_family" {
  description = "The deploy job registers a new revision of this family with each image, and runs `migrate` from it."
  value       = aws_ecs_task_definition.jobs.family
}

output "schedule_names" {
  value = [for schedule in aws_scheduler_schedule.jobs : schedule.name]
}
