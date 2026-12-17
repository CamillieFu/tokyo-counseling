variable "name" {
  description = "Prefix for resource names."
  type        = string
}

variable "cidr_block" {
  description = "The VPC's address range; public subnets take the first two /20s, private ones from the ninth."
  type        = string
  default     = "10.20.0.0/16"
}
