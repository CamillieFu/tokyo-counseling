variable "name" {
  description = "Prefix for resource names."
  type        = string
}

variable "vpc_id" {
  type = string
}

variable "subnet_ids" {
  description = "Private subnets, one per availability zone."
  type        = list(string)
}

variable "client_security_group_id" {
  description = "The app's security group: allowed to reach both data stores."
  type        = string
}

variable "jobs_security_group_id" {
  description = "The scheduled jobs' security group: allowed to reach Postgres, never Valkey."
  type        = string
}

variable "kms_key_arn" {
  description = "The data key, for encryption at rest and the managed master password."
  type        = string
}

variable "postgres_instance_class" {
  type    = string
  default = "db.t4g.small"
}

variable "valkey_node_type" {
  type    = string
  default = "cache.t4g.small"
}
