output "origin_certificate_arn" {
  description = "The validated regional certificate for origin.<domain>, for the load balancer."
  value       = aws_acm_certificate_validation.origin.certificate_arn
}

output "distribution_id" {
  value = aws_cloudfront_distribution.main.id
}

output "support_bucket" {
  description = "Where the deploy job uploads the static support page, rendered from the verified contacts."
  value       = aws_s3_bucket.support.bucket
}
