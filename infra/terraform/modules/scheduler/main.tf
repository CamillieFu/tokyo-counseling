# The scheduled jobs (05 §3, 06 §1): EventBridge Scheduler starts each one as a one-off ECS task from
# the app's image, overriding its command. No HTTP endpoint and no shared secret: nothing on the internet
# can trigger a job. The jobs get their own task definition, with only the two secrets they read, no
# task role (no AWS credentials at all) and no way out of the VPC.

data "aws_region" "current" {}
data "aws_partition" "current" {}
data "aws_caller_identity" "current" {}

# ECR keeps image layers in S3, reached through the VPC's gateway endpoint.
data "aws_ec2_managed_prefix_list" "s3" {
  name = "com.amazonaws.${data.aws_region.current.region}.s3"
}

locals {
  container = "jobs"
  family    = "${var.name}-jobs"
}

# ── Logs: what each run printed (counts and reasons, never account details), 90 days, encrypted ──

resource "aws_cloudwatch_log_group" "jobs" {
  name              = "/ecs/${local.family}"
  retention_in_days = 90
  kms_key_id        = var.logs_kms_key_arn
}

# ── Network: Postgres and the AWS endpoints inside the VPC; nothing outside it ──

resource "aws_security_group" "jobs" {
  name        = local.family
  description = "The job tasks: out to Postgres and the AWS endpoints only; nothing comes in"
  vpc_id      = var.vpc_id
}

resource "aws_vpc_security_group_egress_rule" "jobs_postgres" {
  security_group_id = aws_security_group.jobs.id
  cidr_ipv4         = var.vpc_cidr_block
  ip_protocol       = "tcp"
  from_port         = 5432
  to_port           = 5432
  description       = "To Postgres"
}

resource "aws_vpc_security_group_egress_rule" "jobs_endpoints" {
  security_group_id = aws_security_group.jobs.id
  cidr_ipv4         = var.vpc_cidr_block
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  description       = "To the interface endpoints: ECR, Secrets Manager, KMS, Logs"
}

resource "aws_vpc_security_group_egress_rule" "jobs_s3" {
  security_group_id = aws_security_group.jobs.id
  prefix_list_id    = data.aws_ec2_managed_prefix_list.s3.id
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  description       = "To S3 through the gateway endpoint, for ECR's image layers"
}

# ── The task: the execution role starts it; there is no task role ──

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
  name               = "${local.family}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:${data.aws_partition.current.partition}:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

data "aws_iam_policy_document" "execution_secrets" {
  statement {
    sid       = "ReadTheJobSecrets"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = values(var.secret_arns)
  }
  statement {
    sid       = "DecryptThem"
    actions   = ["kms:Decrypt"]
    resources = [var.kms_key_arn]
  }
}

resource "aws_iam_role_policy" "execution_secrets" {
  name   = "secrets"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution_secrets.json
}

resource "aws_ecs_task_definition" "jobs" {
  family                   = local.family
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  container_definitions = jsonencode([{
    name      = local.container
    image     = "${var.repository_url}:${var.image_tag}"
    essential = true
    # A run without an override only prints the job list: the schedules always name their job.
    command = ["node", "jobs/run.mjs", "--help"]
    secrets = [for name, arn in var.secret_arns : { name = name, valueFrom = arn }]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.jobs.name
        awslogs-region        = data.aws_region.current.region
        awslogs-stream-prefix = local.container
      }
    }
    readonlyRootFilesystem = true
    user                   = "node"
  }])
}

# ── Failed runs: dead letters when a run couldn't start, and an alarm on either kind of failure ──

resource "aws_sqs_queue" "dead_letters" {
  name                      = "${local.family}-dead-letters"
  kms_master_key_id         = var.kms_key_arn
  message_retention_seconds = 1209600 # 14 days, the longest SQS keeps anything
}

resource "aws_cloudwatch_metric_alarm" "dead_letters" {
  alarm_name          = "${local.family}-not-started"
  alarm_description   = "A scheduled job couldn't be started; its retention promise may be running late (06 §1)."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.dead_letters.name }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alarm_topic_arn]
  ok_actions          = [var.alarm_topic_arn]
}

# A run that started but failed: it exited non-zero (auto-delete-inactive does when any account fails,
# and retries next run), or its task never got going.
resource "aws_cloudwatch_event_rule" "job_failed" {
  name        = "${local.family}-failed"
  description = "A job task stopped with a non-zero exit, or failed to start"
  event_pattern = jsonencode({
    source        = ["aws.ecs"]
    "detail-type" = ["ECS Task State Change"]
    detail = {
      clusterArn = [var.cluster_arn]
      group      = ["family:${local.family}"]
      lastStatus = ["STOPPED"]
      "$or" = [
        { containers = { exitCode = [{ "anything-but" = 0 }] } },
        { stopCode = ["TaskFailedToStart"] },
      ]
    }
  })
}

# The event itself is kept as the record of which run failed and why (task metadata, no content).
resource "aws_cloudwatch_log_group" "failures" {
  name              = "/aws/events/${local.family}-failed"
  retention_in_days = 90
  kms_key_id        = var.logs_kms_key_arn
}

data "aws_iam_policy_document" "events_to_logs" {
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.failures.arn}:*"]
    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com", "delivery.logs.amazonaws.com"]
    }
    condition {
      test     = "ArnEquals"
      variable = "aws:SourceArn"
      values   = [aws_cloudwatch_event_rule.job_failed.arn]
    }
  }
}

resource "aws_cloudwatch_log_resource_policy" "events_to_logs" {
  policy_name     = "${local.family}-failed-events"
  policy_document = data.aws_iam_policy_document.events_to_logs.json
}

resource "aws_cloudwatch_event_target" "job_failed" {
  rule = aws_cloudwatch_event_rule.job_failed.name
  arn  = aws_cloudwatch_log_group.failures.arn
}

resource "aws_cloudwatch_metric_alarm" "job_failed" {
  alarm_name          = "${local.family}-failed"
  alarm_description   = "A scheduled job failed; its log group says which and why, and it runs again on schedule."
  namespace           = "AWS/Events"
  metric_name         = "MatchedEvents"
  dimensions          = { RuleName = aws_cloudwatch_event_rule.job_failed.name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [var.alarm_topic_arn]
}

# ── The schedules ──

resource "aws_scheduler_schedule_group" "jobs" {
  name = local.family
}

data "aws_iam_policy_document" "scheduler_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_iam_role" "scheduler" {
  name               = "${local.family}-scheduler"
  assume_role_policy = data.aws_iam_policy_document.scheduler_assume.json
}

data "aws_iam_policy_document" "scheduler" {
  statement {
    sid     = "RunTheJobTask"
    actions = ["ecs:RunTask"]
    # Any revision: the schedules run the latest, which the deploy job registers.
    resources = [
      aws_ecs_task_definition.jobs.arn_without_revision,
      "${aws_ecs_task_definition.jobs.arn_without_revision}:*",
    ]
    condition {
      test     = "ArnEquals"
      variable = "ecs:cluster"
      values   = [var.cluster_arn]
    }
  }
  statement {
    sid       = "PassTheExecutionRole"
    actions   = ["iam:PassRole"]
    resources = [aws_iam_role.execution.arn]
    condition {
      test     = "StringEquals"
      variable = "iam:PassedToService"
      values   = ["ecs-tasks.amazonaws.com"]
    }
  }
  statement {
    sid       = "DeadLetters"
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.dead_letters.arn]
  }
  statement {
    sid       = "EncryptedDeadLetters"
    actions   = ["kms:GenerateDataKey", "kms:Decrypt"]
    resources = [var.kms_key_arn]
  }
}

resource "aws_iam_role_policy" "scheduler" {
  name   = "run-jobs"
  role   = aws_iam_role.scheduler.id
  policy = data.aws_iam_policy_document.scheduler.json
}

resource "aws_scheduler_schedule" "jobs" {
  for_each   = var.jobs
  name       = each.key
  group_name = aws_scheduler_schedule_group.jobs.name

  schedule_expression          = each.value
  schedule_expression_timezone = "Asia/Tokyo"
  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = var.cluster_arn
    role_arn = aws_iam_role.scheduler.arn
    input = jsonencode({
      containerOverrides = [{ name = local.container, command = ["node", "jobs/run.mjs", each.key] }]
    })

    ecs_parameters {
      # Without a revision, ECS runs the latest one: the image the deploy job last registered.
      # ⚠ Confirm on the first apply that Scheduler passes the revision-less ARN through to RunTask.
      task_definition_arn = aws_ecs_task_definition.jobs.arn_without_revision
      launch_type         = "FARGATE"
      task_count          = 1
      network_configuration {
        subnets          = var.private_subnet_ids
        security_groups  = [aws_security_group.jobs.id]
        assign_public_ip = false
      }
    }

    # Every job is safe to re-run, so a run that couldn't start is retried for up to an hour.
    retry_policy {
      maximum_event_age_in_seconds = 3600
      maximum_retry_attempts       = 3
    }
    dead_letter_config {
      arn = aws_sqs_queue.dead_letters.arn
    }
  }
}
