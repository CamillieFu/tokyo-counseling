# The app (05 §2, ADR 0002): the Docker image on ECS Fargate, two or more tasks across two zones,
# behind an Application Load Balancer that only CloudFront can reach.

data "aws_region" "current" {}
data "aws_partition" "current" {}

# CloudFront's origin-facing addresses: the only ones the load balancer accepts (05 §2).
data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

locals {
  container = "app"
  port      = 3000
}

# ── Registry: immutable tags, scanned on push, old images expire ──

resource "aws_ecr_repository" "app" {
  name                 = var.name
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
  encryption_configuration {
    encryption_type = "KMS"
    kms_key         = var.kms_key_arn
  }
}

resource "aws_ecr_lifecycle_policy" "app" {
  repository = aws_ecr_repository.app.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the 20 most recent images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 20 }
      action       = { type = "expire" }
    }]
  })
}

# ── Logs: structured JSON with no message content (05 §8), kept 90 days, encrypted ──

resource "aws_cloudwatch_log_group" "app" {
  name              = "/ecs/${var.name}"
  retention_in_days = 90
  kms_key_id        = var.logs_kms_key_arn
}

# ── Kill switch (05 §3): read by the app every 30 s, so it takes effect without a redeploy ──

resource "aws_ssm_parameter" "kill_switch" {
  name  = "/${var.name}/kill-switch"
  type  = "String"
  value = "off"
  lifecycle {
    ignore_changes = [value] # flipped by operators, not by Terraform
  }
}

# ── The deployed image tag: written by the deploy job, read by anything that must run the same image ──

resource "aws_ssm_parameter" "image_tag" {
  name  = "/${var.name}/image-tag"
  type  = "String"
  value = var.image_tag
  lifecycle {
    ignore_changes = [value] # the deploy job owns it from the first deploy on
  }
}

# ── Security groups ──

resource "aws_security_group" "alb" {
  name        = "${var.name}-alb"
  description = "HTTPS from CloudFront only"
  vpc_id      = var.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "alb_from_cloudfront" {
  security_group_id = aws_security_group.alb.id
  prefix_list_id    = data.aws_ec2_managed_prefix_list.cloudfront.id
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  description       = "HTTPS from CloudFront's origin-facing addresses"
}

resource "aws_vpc_security_group_egress_rule" "alb_to_app" {
  security_group_id            = aws_security_group.alb.id
  referenced_security_group_id = aws_security_group.app.id
  ip_protocol                  = "tcp"
  from_port                    = local.port
  to_port                      = local.port
  description                  = "To the app tasks"
}

resource "aws_security_group" "app" {
  name        = "${var.name}-app"
  description = "The app tasks: from the load balancer; out to AWS, Anthropic and the data stores"
  vpc_id      = var.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "app_from_alb" {
  security_group_id            = aws_security_group.app.id
  referenced_security_group_id = aws_security_group.alb.id
  ip_protocol                  = "tcp"
  from_port                    = local.port
  to_port                      = local.port
  description                  = "From the load balancer"
}

# Anthropic and the sign-in providers are outside AWS, on HTTPS (through the NAT gateway).
#trivy:ignore:AVD-AWS-0104 The app must call Anthropic's API over the internet; only HTTPS is open.
resource "aws_vpc_security_group_egress_rule" "app_https" {
  security_group_id = aws_security_group.app.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  description       = "HTTPS to AWS endpoints, Anthropic and sign-in providers"
}

resource "aws_vpc_security_group_egress_rule" "app_data" {
  for_each          = toset(["5432", "6379"])
  security_group_id = aws_security_group.app.id
  cidr_ipv4         = var.vpc_cidr_block
  ip_protocol       = "tcp"
  from_port         = tonumber(each.key)
  to_port           = tonumber(each.key)
  description       = "To the data stores inside the VPC"
}

# ── Load balancer: requests must carry CloudFront's secret header, so nobody can skip the WAF ──

#trivy:ignore:AVD-AWS-0053 Public by design: it's CloudFront's origin, and its security group admits only CloudFront.
resource "aws_lb" "main" {
  name                       = var.name
  load_balancer_type         = "application"
  internal                   = false
  subnets                    = var.public_subnet_ids
  security_groups            = [aws_security_group.alb.id]
  drop_invalid_header_fields = true
  enable_deletion_protection = true
  # Streams send a chunk every few hundred milliseconds, but the first can wait on the model (06 §6).
  idle_timeout = 120
}

resource "aws_lb_target_group" "app" {
  name        = var.name
  port        = local.port
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = var.vpc_id
  # A deploy lets replies already streaming finish before an old task goes away.
  deregistration_delay = 120

  health_check {
    path                = "/api/health"
    matcher             = "200"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.certificate_arn

  # Anything without CloudFront's header is refused.
  default_action {
    type = "fixed-response"
    fixed_response {
      content_type = "text/plain"
      message_body = "Forbidden"
      status_code  = "403"
    }
  }
}

resource "aws_lb_listener_rule" "from_cloudfront" {
  listener_arn = aws_lb_listener.https.arn
  priority     = 1

  condition {
    # The current value, and during a rotation the next one too: CloudFront takes minutes to switch.
    http_header {
      http_header_name = "X-Origin-Verify"
      values           = compact([var.origin_verify_secret, var.origin_verify_next_secret])
    }
  }
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app.arn
  }
}

# ── IAM: the execution role starts the task; the task role is what the app itself may do ──

data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "execution" {
  name               = "${var.name}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:${data.aws_partition.current.partition}:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "execution_secrets" {
  statement {
    sid       = "ReadTheAppSecrets"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = values(var.secret_arns)
  }
  statement {
    sid       = "DecryptThem"
    actions   = ["kms:Decrypt"]
    resources = [var.kms_key_arn]
    # Only on Secrets Manager's behalf: the same key wraps every user's data key.
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["secretsmanager.${data.aws_region.current.region}.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "execution_secrets" {
  name   = "secrets"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_secrets.json
}

resource "aws_iam_role" "task" {
  name               = "${var.name}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

data "aws_iam_policy_document" "task" {
  statement {
    sid       = "ReadTheKillSwitch"
    actions   = ["ssm:GetParameter"]
    resources = [aws_ssm_parameter.kill_switch.arn]
  }
  statement {
    sid       = "EnvelopeEncryption"
    actions   = ["kms:GenerateDataKey", "kms:Decrypt"]
    resources = [var.kms_key_arn]
    # Only per-user data keys (06 §2): every call names exactly one user, so the app can't use this key
    # for anything else, and CloudTrail records whose key each unwrap was.
    condition {
      test     = "ForAllValues:StringEquals"
      variable = "kms:EncryptionContextKeys"
      values   = ["user_id"]
    }
    condition {
      test     = "Null"
      variable = "kms:EncryptionContext:user_id"
      values   = ["false"]
    }
  }
  statement {
    sid       = "ValkeyIamAuth"
    actions   = ["elasticache:Connect"]
    resources = [var.valkey_replication_group_arn, var.valkey_user_arn]
  }
}

resource "aws_iam_role_policy" "task" {
  name   = "app"
  role   = aws_iam_role.task.id
  policy = data.aws_iam_policy_document.task.json
}

# ── The service ──

resource "aws_ecs_cluster" "main" {
  name = var.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_ecs_task_definition" "app" {
  family                   = var.name
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.task_cpu
  memory                   = var.task_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  # Graviton: cheaper per vCPU (05 §2). The deploy job builds the image for linux/arm64.
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  container_definitions = jsonencode([{
    name         = local.container
    image        = "${aws_ecr_repository.app.repository_url}:${var.image_tag}"
    essential    = true
    portMappings = [{ containerPort = local.port, protocol = "tcp" }]
    environment = [
      for name, value in {
        HIDAMARI_ENV = "production"
        # Longer than the load balancer's 120 s idle timeout, so it never reuses a connection Node has
        # already closed (which would be a 502, and CloudFront's outage page mid-conversation).
        KEEP_ALIVE_TIMEOUT           = "125000"
        CHAT_MODEL                   = var.chat_model
        CLASSIFIER_MODEL             = var.classifier_model
        ANTHROPIC_ATTEMPTS_PER_MIN   = tostring(var.anthropic_attempts_per_min)
        ANTHROPIC_MAX_CONCURRENT     = tostring(var.anthropic_max_concurrent)
        PUBLIC_ORIGIN                = var.public_origin
        REDIS_URL                    = var.valkey_url
        KMS_KEY_ID                   = var.kms_key_arn
        KILL_SWITCH_PARAMETER        = aws_ssm_parameter.kill_switch.name
        ANTHROPIC_MONTHLY_BUDGET_USD = tostring(var.monthly_ai_budget_usd)
        # T counts the extra task set a deploy runs alongside the old one (06 §8).
        ANTHROPIC_MAX_TASKS = tostring(var.max_tasks * 2)
      } : { name = name, value = value }
    ]
    secrets = [for name, arn in var.secret_arns : { name = name, valueFrom = arn }]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.app.name
        awslogs-region        = data.aws_region.current.region
        awslogs-stream-prefix = local.container
      }
    }
    # Next.js writes its cache under .next at runtime, so the root filesystem stays writable.
    readonlyRootFilesystem = false
    user                   = "node"
  }])
}

resource "aws_ecs_service" "app" {
  name            = var.name
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.app.arn
  desired_count   = var.min_tasks
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [aws_security_group.app.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.app.arn
    container_name   = local.container
    container_port   = local.port
  }

  # New tasks start before old ones stop, and a deploy whose tasks fail their health check rolls back.
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  health_check_grace_period_seconds = 30

  lifecycle {
    # Autoscaling owns the count; the deploy job owns which task definition (and image) runs, so a
    # later `terraform apply` never rolls production back to an older image.
    ignore_changes = [desired_count, task_definition]
  }
}

# ── Autoscaling between min and max tasks, on CPU and on requests per task ──

resource "aws_appautoscaling_target" "app" {
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.app.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.min_tasks
  max_capacity       = var.max_tasks
}

resource "aws_appautoscaling_policy" "cpu" {
  name               = "${var.name}-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.app.service_namespace
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  target_tracking_scaling_policy_configuration {
    target_value = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}

resource "aws_appautoscaling_policy" "requests" {
  name               = "${var.name}-requests"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.app.service_namespace
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  target_tracking_scaling_policy_configuration {
    target_value = var.requests_per_task
    predefined_metric_specification {
      predefined_metric_type = "ALBRequestCountPerTarget"
      resource_label         = "${aws_lb.main.arn_suffix}/${aws_lb_target_group.app.arn_suffix}"
    }
  }
}
