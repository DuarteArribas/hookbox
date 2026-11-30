# The site (ADR-0003, ADR-0020): the built frontend in a private bucket, served
# by CloudFront. Only the distribution can read the bucket (OAC). The files are
# uploaded by scripts/deploy-site.sh, not by Terraform.

# --- The bucket ---

resource "aws_s3_bucket" "site" {
  # Bucket names are global across AWS, so AWS appends a unique suffix.
  bucket_prefix = "${local.name_prefix}-site-"

  # The files are build output that every deploy uploads again, so
  # `terraform destroy` may delete them along with the bucket.
  force_destroy = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "site" {
  bucket = aws_s3_bucket.site.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256" # SSE-S3: free, and CloudFront's OAC reads it without extra keys
    }
  }
}

# Nobody reads the bucket directly: visitors go through CloudFront.
resource "aws_s3_bucket_public_access_block" "site" {
  bucket = aws_s3_bucket.site.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# ACLs off: access is decided by the bucket policy alone. OAC requires this.
resource "aws_s3_bucket_ownership_controls" "site" {
  bucket = aws_s3_bucket.site.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_policy" "site" {
  bucket = aws_s3_bucket.site.id
  policy = data.aws_iam_policy_document.site.json

  # A policy that names a service principal is not "public", but applying it
  # before the block is in place could race with it.
  depends_on = [aws_s3_bucket_public_access_block.site]
}

data "aws_iam_policy_document" "site" {
  # OAC: the CloudFront service may read files, but only for our distribution.
  # Without the SourceArn condition, any distribution in any account could
  # read the bucket through CloudFront (the confused deputy).
  statement {
    sid       = "AllowSiteDistributionRead"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.site.arn}/*"]

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.site.arn]
    }
  }

  # CloudFront reaches S3 over HTTPS: viewers are redirected to HTTPS first,
  # and an S3 origin uses the viewer's protocol.
  statement {
    sid       = "DenyInsecureTransport"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.site.arn, "${aws_s3_bucket.site.arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

# --- CloudFront ---

# Makes CloudFront sign every request to the bucket (SigV4), so the bucket
# policy can recognise it.
resource "aws_cloudfront_origin_access_control" "site" {
  name                              = "${local.name_prefix}-site"
  description                       = "Lets the site distribution read the site bucket."
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

# AWS-managed: caches by path only (no cookies or query strings), compresses
# with gzip and Brotli, and follows the files' Cache-Control (1 s to 1 year).
data "aws_cloudfront_cache_policy" "caching_optimized" {
  name = "Managed-CachingOptimized"
}

# Security headers on every response (NFR-17, TM-3, TM-7). The CSP is
# explained in ADR-0020. `override` replaces any value the origin sends.
resource "aws_cloudfront_response_headers_policy" "site" {
  name    = "${local.name_prefix}-site"
  comment = "Security headers for the Hookbox site (ADR-0020)."

  security_headers_config {
    content_security_policy {
      content_security_policy = join("; ", [
        "default-src 'none'", # anything not listed below is refused
        "script-src 'self'",  # only our own script files: no inline or injected script
        "style-src 'self'",
        "img-src 'self'",
        "connect-src ${local.api_connect_src}", # the page may only call API Gateway
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'", # no site may frame the page (clickjacking, TM-7)
      ])
      override = true
    }

    # The older header for framing, for browsers without frame-ancestors.
    frame_options {
      frame_option = "DENY"
      override     = true
    }

    # HSTS: browsers use HTTPS only for this address, for a year.
    strict_transport_security {
      access_control_max_age_sec = 31536000
      override                   = true
    }

    # Browsers trust the declared content type and never guess one.
    content_type_options {
      override = true
    }

    # Our URLs are never sent to other sites.
    referrer_policy {
      referrer_policy = "no-referrer"
      override        = true
    }
  }
}

resource "aws_cloudfront_distribution" "site" {
  enabled             = true
  comment             = "Hookbox site (${local.name_prefix})"
  default_root_object = "index.html"
  price_class         = "PriceClass_100" # edges in North America and Europe only: the cheapest
  http_version        = "http2and3"
  is_ipv6_enabled     = true

  origin {
    origin_id                = "site-bucket"
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }

  default_cache_behavior {
    target_origin_id           = "site-bucket"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"] # a static site: nothing is ever written through it
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.caching_optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  # The free *.cloudfront.net certificate: no custom domain (cost, ADR-0020).
  viewer_certificate {
    cloudfront_default_certificate = true
  }
}
