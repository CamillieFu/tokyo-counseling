# Production (05 §2): Tokyo, composed from the modules. Never applied in this repo (05 §1); CI checks
# that it's valid, linted and passes a security scan.

provider "aws" {
  region = "ap-northeast-1"
  default_tags {
    tags = { Project = "hidamari", Environment = "prod", ManagedBy = "terraform" }
  }
}

# CloudFront's viewer certificate and its web ACL must be in us-east-1.
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = { Project = "hidamari", Environment = "prod", ManagedBy = "terraform" }
  }
}

locals {
  name = "hidamari"
}

module "network" {
  source = "../../modules/network"
  name   = local.name
}

module "secrets" {
  source = "../../modules/secrets"
  name   = local.name
}

module "data" {
  source                   = "../../modules/data"
  name                     = local.name
  vpc_id                   = module.network.vpc_id
  subnet_ids               = module.network.private_subnet_ids
  client_security_group_id = module.app.security_group_id
  jobs_security_group_id   = module.scheduler.security_group_id
  kms_key_arn              = module.secrets.data_key_arn
}

module "app" {
  source                       = "../../modules/app"
  name                         = local.name
  vpc_id                       = module.network.vpc_id
  vpc_cidr_block               = module.network.cidr_block
  public_subnet_ids            = module.network.public_subnet_ids
  private_subnet_ids           = module.network.private_subnet_ids
  kms_key_arn                  = module.secrets.data_key_arn
  logs_kms_key_arn             = module.secrets.logs_key_arn
  certificate_arn              = module.edge.origin_certificate_arn
  origin_verify_secret         = var.origin_verify_secret
  origin_verify_next_secret    = var.origin_verify_next_secret
  secret_arns                  = module.secrets.app_secret_arns
  valkey_url                   = module.data.valkey_url
  valkey_replication_group_arn = module.data.valkey_replication_group_arn
  valkey_user_arn              = module.data.valkey_user_arn
  public_origin                = "https://${var.domain_name}"
  monthly_ai_budget_usd        = var.monthly_ai_budget_usd
  max_tasks                    = var.max_tasks
}

module "edge" {
  source               = "../../modules/edge"
  name                 = local.name
  domain_name          = var.domain_name
  hosted_zone_id       = var.hosted_zone_id
  alb_dns_name         = module.app.alb_dns_name
  alb_zone_id          = module.app.alb_zone_id
  origin_verify_secret = var.origin_verify_secret
  providers = {
    aws           = aws
    aws.us_east_1 = aws.us_east_1
  }
}

module "scheduler" {
  source              = "../../modules/scheduler"
  name                = local.name
  vpc_id              = module.network.vpc_id
  vpc_cidr_block      = module.network.cidr_block
  private_subnet_ids  = module.network.private_subnet_ids
  cluster_arn         = module.app.cluster_arn
  repository_url      = module.app.ecr_repository_url
  image_tag_parameter = module.app.image_tag_parameter
  # Only what the jobs read: no Anthropic key or token keys in a task that never serves a request.
  secret_arns = {
    for name, arn in module.secrets.app_secret_arns : name => arn
    if contains(["DATABASE_URL", "SUBJECT_HASH_KEY"], name)
  }
  kms_key_arn      = module.secrets.data_key_arn
  logs_kms_key_arn = module.secrets.logs_key_arn
  alarm_topic_arn  = module.observability.alarm_topic_arn
}

module "observability" {
  source                  = "../../modules/observability"
  name                    = local.name
  app_log_group_name      = module.app.log_group_name
  alb_arn_suffix          = module.app.alb_arn_suffix
  target_group_arn_suffix = module.app.target_group_arn_suffix
  alarm_emails            = var.alarm_emails
  kms_key_arn             = module.secrets.logs_key_arn
}
