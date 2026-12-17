output "ecr_repository_url" {
  description = "Where the deploy job pushes the image."
  value       = module.app.ecr_repository_url
}

output "cluster_name" {
  value = module.app.cluster_name
}

output "service_name" {
  value = module.app.service_name
}

output "support_bucket" {
  value = module.edge.support_bucket
}

output "distribution_id" {
  value = module.edge.distribution_id
}

output "postgres_endpoint" {
  value = module.data.postgres_endpoint
}
