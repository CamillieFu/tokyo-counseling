# CloudFront's viewer certificate and web ACL must be in us-east-1, hence the aliased provider.
terraform {
  required_version = ">= 1.17"
  required_providers {
    aws = {
      source                = "hashicorp/aws"
      version               = ">= 6.74, < 7"
      configuration_aliases = [aws.us_east_1]
    }
  }
}
