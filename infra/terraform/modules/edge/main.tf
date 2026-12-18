# The edge (05 §2): CloudFront in front of the load balancer, AWS WAF, the domain and its certificates,
# and the static support page that keeps the hotlines reachable when every app task is down.
# CloudFront's certificate and web ACL must live in us-east-1, hence the second provider.


locals {
  origin_domain = "origin.${var.domain_name}"
  # The static support page, served from S3 for 502–504 and WAF blocks (03 §11).
  support_path = "/static-support/index.html"
}

# ── Certificates: one for viewers (us-east-1, for CloudFront), one for the origin (here, for the ALB) ──

resource "aws_acm_certificate" "viewer" {
  provider          = aws.us_east_1
  domain_name       = var.domain_name
  validation_method = "DNS"
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_acm_certificate" "origin" {
  domain_name       = local.origin_domain
  validation_method = "DNS"
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "validation" {
  for_each = {
    for option in concat(
      tolist(aws_acm_certificate.viewer.domain_validation_options),
      tolist(aws_acm_certificate.origin.domain_validation_options),
    ) : option.domain_name => option
  }
  zone_id         = var.hosted_zone_id
  name            = each.value.resource_record_name
  type            = each.value.resource_record_type
  records         = [each.value.resource_record_value]
  ttl             = 300
  allow_overwrite = true
}

resource "aws_acm_certificate_validation" "viewer" {
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.viewer.arn
  validation_record_fqdns = [aws_route53_record.validation[var.domain_name].fqdn]
}

resource "aws_acm_certificate_validation" "origin" {
  certificate_arn         = aws_acm_certificate.origin.arn
  validation_record_fqdns = [aws_route53_record.validation[local.origin_domain].fqdn]
}

# ── The static support page: private bucket, readable only by this distribution ──

#trivy:ignore:AVD-AWS-0089 Access logs for a bucket holding one public page add nothing.
resource "aws_s3_bucket" "support" {
  bucket_prefix = "${var.name}-support-"
}

resource "aws_s3_bucket_public_access_block" "support" {
  bucket                  = aws_s3_bucket.support.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "support" {
  bucket = aws_s3_bucket.support.id
  versioning_configuration {
    status = "Enabled"
  }
}

#trivy:ignore:AVD-AWS-0132 The page is public content (hotline numbers); S3-managed encryption is enough.
resource "aws_s3_bucket_server_side_encryption_configuration" "support" {
  bucket = aws_s3_bucket.support.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_cloudfront_origin_access_control" "support" {
  name                              = "${var.name}-support"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

data "aws_iam_policy_document" "support_bucket" {
  statement {
    sid       = "CloudFrontReads"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.support.arn}/*"]
    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.main.arn]
    }
  }
}

resource "aws_s3_bucket_policy" "support" {
  bucket = aws_s3_bucket.support.id
  policy = data.aws_iam_policy_document.support_bucket.json
}

# ── Request handling ──

# Internal routes are never reachable from outside (05 §2).
resource "aws_cloudfront_function" "block_internal" {
  name    = "${var.name}-block-internal"
  runtime = "cloudfront-js-2.0"
  publish = true
  code    = <<-EOT
    function handler(event) {
      if (event.request.uri.startsWith("/api/internal/")) {
        return { statusCode: 404, statusDescription: "Not Found" };
      }
      return event.request;
    }
  EOT
}

# Exactly the headers the app needs. The Host header stays CloudFront's (the origin certificate is for
# origin.<domain>); CloudFront-Viewer-Address is the only client address the app trusts (05 §2).
resource "aws_cloudfront_origin_request_policy" "app" {
  name = "${var.name}-app"
  headers_config {
    header_behavior = "whitelist"
    headers {
      items = ["Origin", "Content-Type", "Accept", "Accept-Language", "User-Agent", "CloudFront-Viewer-Address"]
    }
  }
  cookies_config {
    cookie_behavior = "all"
  }
  query_strings_config {
    query_string_behavior = "all"
  }
}

data "aws_cloudfront_cache_policy" "disabled" {
  name = "Managed-CachingDisabled"
}

data "aws_cloudfront_cache_policy" "optimized" {
  name = "Managed-CachingOptimized"
}

resource "aws_cloudfront_response_headers_policy" "security" {
  name = "${var.name}-security"
  security_headers_config {
    strict_transport_security {
      access_control_max_age_sec = 63072000
      include_subdomains         = true
      preload                    = true
      override                   = true
    }
    content_type_options {
      override = true
    }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    referrer_policy {
      referrer_policy = "no-referrer"
      override        = true
    }
  }
}

# The static support page has no scripts at all, so its policy allows none (the app's pages carry
# their own nonce CSP, which the policy above must not override).
resource "aws_cloudfront_response_headers_policy" "support_page" {
  name = "${var.name}-support-page"
  security_headers_config {
    content_security_policy {
      content_security_policy = "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
      override                = true
    }
    strict_transport_security {
      access_control_max_age_sec = 63072000
      include_subdomains         = true
      preload                    = true
      override                   = true
    }
    content_type_options {
      override = true
    }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    referrer_policy {
      referrer_policy = "no-referrer"
      override        = true
    }
  }
  custom_headers_config {
    items {
      header   = "Permissions-Policy"
      value    = "camera=(), microphone=(), geolocation=()"
      override = true
    }
  }
}

#trivy:ignore:AVD-AWS-0010 Access logs are off by default (05 §3): they'd record who visited a mental-health service. On only for an investigation, kept 7 days.
resource "aws_cloudfront_distribution" "main" {
  enabled         = true
  is_ipv6_enabled = true
  http_version    = "http2and3"
  aliases         = [var.domain_name]
  price_class     = "PriceClass_200" # includes Japan
  web_acl_id      = aws_wafv2_web_acl.main.arn
  comment         = var.name

  origin {
    origin_id   = "app"
    domain_name = local.origin_domain
    custom_origin_config {
      http_port                = 80
      https_port               = 443
      origin_protocol_policy   = "https-only"
      origin_ssl_protocols     = ["TLSv1.2"]
      origin_read_timeout      = 60 # the longest wait for a reply's first bytes (06 §6)
      origin_keepalive_timeout = 60
    }
    custom_header {
      name  = "X-Origin-Verify"
      value = var.origin_verify_secret
    }
  }

  origin {
    origin_id                = "support"
    domain_name              = aws_s3_bucket.support.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.support.id
  }

  # Pages and the API: never cached, streams pass straight through.
  default_cache_behavior {
    target_origin_id           = "app"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = data.aws_cloudfront_cache_policy.disabled.id
    origin_request_policy_id   = aws_cloudfront_origin_request_policy.app.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.security.id
    compress                   = false # compression could hold back a streamed reply (ADR 0006)
    function_association {
      event_type   = "viewer-request"
      function_arn = aws_cloudfront_function.block_internal.arn
    }
  }

  # Next.js's hashed static files: cached and compressed at the edge.
  ordered_cache_behavior {
    path_pattern               = "/_next/static/*"
    target_origin_id           = "app"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = data.aws_cloudfront_cache_policy.optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.security.id
    compress                   = true
  }

  ordered_cache_behavior {
    path_pattern               = "/static-support/*"
    target_origin_id           = "support"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = data.aws_cloudfront_cache_policy.optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.support_page.id
    compress                   = true
  }

  # Every app task down: the static support page instead. The app itself never answers 502–504
  # (03 §10), so these always mean an outage, never one of its own JSON errors.
  dynamic "custom_error_response" {
    for_each = [502, 503, 504]
    content {
      error_code            = custom_error_response.value
      response_code         = 503
      response_page_path    = local.support_path
      error_caching_min_ttl = 10
    }
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.viewer.certificate_arn
    ssl_support_method       = "sni-only"
    minimum_protocol_version = "TLSv1.2_2021"
  }
}

# ── AWS WAF ──

#trivy:ignore:AVD-AWS-0344 WAF logging is off by default for the same reason as access logs (05 §3).
resource "aws_wafv2_web_acl" "main" {
  provider = aws.us_east_1
  name     = var.name
  scope    = "CLOUDFRONT"

  default_action {
    allow {}
  }

  # A block never hides the hotlines: a short page with the emergency numbers and a link to the full
  # list (03 §11).
  custom_response_body {
    key          = "support"
    content_type = "TEXT_HTML"
    content      = <<-EOT
      <!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <title>陽だまり</title>
      <p>いま、うまくつながりません。少し時間をおいて、もう一度ひらいてください。</p>
      <p>いますぐ助けが必要なときは <a href="tel:119">119</a>（救急）・<a href="tel:110">110</a>（警察）。</p>
      <p><a href="${local.support_path}">話せる場所の一覧</a></p>
      <hr><p lang="en">Can't connect right now. In an emergency, call 119 (ambulance) or 110 (police).
      <a href="${local.support_path}">Places you can talk to</a></p>
    EOT
  }

  # Floods only: well above the app's own limits (03 §11), per address. The full contact list and
  # Next's static files never count, so a blocked person can still open the list from the block page,
  # and a shared network's page loads don't use up its allowance.
  rule {
    name     = "rate-per-address"
    priority = 1
    action {
      block {
        custom_response {
          response_code            = 429
          custom_response_body_key = "support"
        }
      }
    }
    statement {
      rate_based_statement {
        limit              = var.waf_rate_limit_per_5_min
        aggregate_key_type = "IP"
        scope_down_statement {
          not_statement {
            statement {
              or_statement {
                dynamic "statement" {
                  for_each = ["/static-support/", "/_next/static/"]
                  content {
                    byte_match_statement {
                      search_string         = statement.value
                      positional_constraint = "STARTS_WITH"
                      field_to_match {
                        uri_path {}
                      }
                      text_transformation {
                        priority = 0
                        type     = "NONE"
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.name}-rate"
      sampled_requests_enabled   = false
    }
  }

  # AWS's managed rules only count and label here; the two rules after them block on those labels with
  # the support page, so no block ever hides the hotlines (03 §11).
  dynamic "rule" {
    for_each = {
      common     = { priority = 2, group = "AWSManagedRulesCommonRuleSet" }
      bad-inputs = { priority = 3, group = "AWSManagedRulesKnownBadInputsRuleSet" }
    }
    content {
      name     = rule.key
      priority = rule.value.priority
      override_action {
        count {}
      }
      statement {
        managed_rule_group_statement {
          vendor_name = "AWS"
          name        = rule.value.group
        }
      }
      visibility_config {
        cloudwatch_metrics_enabled = true
        metric_name                = "${var.name}-${rule.key}"
        sampled_requests_enabled   = false
      }
    }
  }

  # The common rules block everywhere except the chat: a Japanese conversation passes 8 KB after a few
  # turns, and free text about feelings trips the XSS and size rules; a block must never cut one off.
  rule {
    name     = "block-common-outside-chat"
    priority = 4
    action {
      block {
        custom_response {
          response_code            = 403
          custom_response_body_key = "support"
        }
      }
    }
    statement {
      and_statement {
        statement {
          label_match_statement {
            scope = "NAMESPACE"
            key   = "awswaf:managed:aws:core-rule-set:"
          }
        }
        statement {
          not_statement {
            statement {
              byte_match_statement {
                search_string         = "/api/chat"
                positional_constraint = "STARTS_WITH"
                field_to_match {
                  uri_path {}
                }
                text_transformation {
                  priority = 0
                  type     = "NONE"
                }
              }
            }
          }
        }
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.name}-block-common"
      sampled_requests_enabled   = false
    }
  }

  rule {
    name     = "block-bad-inputs"
    priority = 5
    action {
      block {
        custom_response {
          response_code            = 403
          custom_response_body_key = "support"
        }
      }
    }
    statement {
      label_match_statement {
        scope = "NAMESPACE"
        key   = "awswaf:managed:aws:known-bad-inputs:"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "${var.name}-block-bad-inputs"
      sampled_requests_enabled   = false
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = var.name
    sampled_requests_enabled   = false
  }
}

# ── DNS ──

resource "aws_route53_record" "site" {
  for_each = toset(["A", "AAAA"])
  zone_id  = var.hosted_zone_id
  name     = var.domain_name
  type     = each.key
  alias {
    name                   = aws_cloudfront_distribution.main.domain_name
    zone_id                = aws_cloudfront_distribution.main.hosted_zone_id
    evaluate_target_health = false
  }
}

resource "aws_route53_record" "origin" {
  zone_id = var.hosted_zone_id
  name    = local.origin_domain
  type    = "A"
  alias {
    name                   = var.alb_dns_name
    zone_id                = var.alb_zone_id
    evaluate_target_health = true
  }
}
