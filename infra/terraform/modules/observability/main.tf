# Observability without content (05 §8): the app writes one JSON line per count (never message text);
# metric filters turn them into CloudWatch metrics, and alarms tell a person when something that
# matters breaks.

locals {
  namespace = "Hidamari"

  # Counted by the app (src/ports/metrics.ts) and what each alarm protects.
  counted = {
    classifier_failure       = { threshold = 10, description = "The safety classifier is failing: indirect crisis words may be missed (06 §5)." }
    rate_limit_store_failure = { threshold = 5, description = "Valkey is unreachable: rate limits are on the halved in-memory fallback (03 §11)." }
    network_unknown          = { threshold = 1, description = "Requests without CloudFront's viewer address: a misconfiguration (05 §2)." }
    reply_failure            = { threshold = 10, description = "Replies are failing: people see 'can't connect' (06 §6)." }
    wrap_up_failure          = { threshold = 10, description = "The teen wrap-up is failing (06 §9)." }
  }
}

resource "aws_sns_topic" "alarms" {
  name              = "${var.name}-alarms"
  kms_master_key_id = var.kms_key_arn
}

resource "aws_sns_topic_subscription" "email" {
  for_each  = toset(var.alarm_emails)
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = each.key
}

resource "aws_cloudwatch_log_metric_filter" "counted" {
  for_each       = local.counted
  name           = "${var.name}-${each.key}"
  log_group_name = var.app_log_group_name
  pattern        = "{ $.metric = \"${each.key}\" }"
  metric_transformation {
    namespace     = local.namespace
    name          = each.key
    value         = "1"
    default_value = "0"
  }
}

resource "aws_cloudwatch_metric_alarm" "counted" {
  for_each            = local.counted
  alarm_name          = "${var.name}-${each.key}"
  alarm_description   = each.value.description
  namespace           = local.namespace
  metric_name         = each.key
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = each.value.threshold
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
  depends_on          = [aws_cloudwatch_log_metric_filter.counted]
}

# Refusals by either model show crisis contacts; a spike means many people in distress or a prompt
# problem (05 §8), and someone should look either way.
resource "aws_cloudwatch_log_metric_filter" "refusals" {
  name           = "${var.name}-refusals"
  log_group_name = var.app_log_group_name
  pattern        = "{ ($.metric = \"reply_refusal\") || ($.metric = \"classifier_refusal\") || ($.metric = \"wrap_up_refusal\") }"
  metric_transformation {
    namespace     = local.namespace
    name          = "refusals"
    value         = "1"
    default_value = "0"
  }
}

resource "aws_cloudwatch_metric_alarm" "refusals" {
  alarm_name          = "${var.name}-refusals"
  alarm_description   = "Model refusals are spiking: many people in distress, or a prompt problem (05 §8)."
  namespace           = local.namespace
  metric_name         = "refusals"
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = var.refusals_per_hour_alarm
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  depends_on          = [aws_cloudwatch_log_metric_filter.refusals]
}

# ── The load balancer's view ──

resource "aws_cloudwatch_metric_alarm" "app_5xx" {
  alarm_name          = "${var.name}-app-5xx"
  alarm_description   = "The app is answering with server errors."
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HTTPCode_Target_5XX_Count"
  dimensions          = { LoadBalancer = var.alb_arn_suffix }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 20
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}

# The load balancer's own 5xx: no healthy task at all, so people are getting the static support page.
resource "aws_cloudwatch_metric_alarm" "outage" {
  alarm_name          = "${var.name}-outage"
  alarm_description   = "The load balancer has no healthy task: people are seeing the static support page."
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HTTPCode_ELB_5XX_Count"
  dimensions          = { LoadBalancer = var.alb_arn_suffix }
  statistic           = "Sum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 5
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}

resource "aws_cloudwatch_metric_alarm" "healthy_tasks" {
  alarm_name          = "${var.name}-healthy-tasks"
  alarm_description   = "Fewer than two healthy tasks: one more failure and people get the static support page."
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HealthyHostCount"
  dimensions          = { LoadBalancer = var.alb_arn_suffix, TargetGroup = var.target_group_arn_suffix }
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 2
  comparison_operator = "LessThanThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}
