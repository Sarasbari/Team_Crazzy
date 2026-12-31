#!/usr/bin/env python3
"""Render deploy/k8s manifests into a temporary directory for `kubectl apply -k`.

Only public build/runtime values go into the ConfigMap. The rendered copy sets
the immutable image reference, namespace, environment-specific public values,
and an ALB Ingress matching either HTTPS (ACM cert + host) or explicit HTTP dev
mode. The private Secret is never rendered here.

Usage:
  python3 scripts/aws/render-manifests.py \
    --base-dir deploy/k8s --out-dir /tmp/render --image <uri@sha256:...> \
    --env-file .env.local --namespace nivaran --alb-mode auto
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

from envfile import load_env_file, setting

PUBLIC_FLAGS = {
    "NEXT_PUBLIC_M2_PREVIEW": "true",
    "NEXT_PUBLIC_M3_COLLECTIVE": "true",
    "NEXT_PUBLIC_M4_VILLAGE": "true",
    "NEXT_PUBLIC_M5_INTELLIGENCE": "true",
}
FLAG_KEYS = (
    "NEXT_PUBLIC_M2_PREVIEW",
    "NEXT_PUBLIC_M3_COLLECTIVE",
    "NEXT_PUBLIC_M4_VILLAGE",
    "NEXT_PUBLIC_M5_INTELLIGENCE",
    "RESOLUTION_ENABLED",
    "RESOLUTION_TRAINING",
    "NIVARAN_HOSTED_DEMO",
    "LANGFUSE_PUBLIC_TRACES",
    "STAFF_SWITCHER",
)


def die(message: str) -> "NoReturn":
    sys.stderr.write(f"[nivaran-manifests] ERROR: {message}\n")
    raise SystemExit(1)


def is_http_url(value: str) -> bool:
    return value.startswith("https://") or value.startswith("http://")


def replace_scalar(text: str, key: str, value: str) -> str:
    pattern = re.compile(rf"^([ \t]*{re.escape(key)}:[ \t]*).*$", re.MULTILINE)
    if len(pattern.findall(text)) != 1:
        die(f"expected exactly one '{key}' entry in the base ConfigMap")
    return pattern.sub(
        lambda match: f"{match.group(1)}{json.dumps(str(value))}", text, count=1
    )


def replace_image(text: str, image: str, filename: str) -> str:
    pattern = re.compile(r"^([ \t]*)image:[ \t]*.*$", re.MULTILINE)
    if len(pattern.findall(text)) != 1:
        die(f"expected exactly one image entry in {filename}")
    return pattern.sub(
        lambda match: f"{match.group(1)}image: {json.dumps(image)}", text, count=1
    )


def resolve_alb(args: argparse.Namespace) -> tuple[str, str, str]:
    mode = (args.alb_mode or "auto").strip().lower()
    host = (args.alb_host or "").strip().lower()
    cert = (args.alb_cert_arn or "").strip()
    if mode not in ("auto", "http", "https"):
        die("ALB_MODE must be auto, http, or https")
    if mode == "auto":
        mode = "https" if (host or cert) else "http"
    if mode == "https":
        if not host or not cert:
            die("ALB_MODE=https requires both ALB_HOST and ALB_CERT_ARN")
        host_pattern = (
            r"^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+"
            r"[a-z]{2,63}$"
        )
        if not re.fullmatch(host_pattern, host):
            die("ALB_HOST must be a lowercase DNS hostname, for example app.example.com")
        arn_match = re.fullmatch(
            r"arn:aws:acm:([a-z0-9-]+):([0-9]{12}):certificate/[A-Za-z0-9-]+", cert
        )
        if not arn_match:
            die("ALB_CERT_ARN must be an ACM certificate ARN")
        if arn_match.group(1) != args.aws_region:
            die(
                f"ALB_CERT_ARN region {arn_match.group(1)} must match "
                f"cluster region {args.aws_region}"
            )
        return mode, host, cert
    # Explicit HTTP dev mode: never attach a host or certificate.
    return "http", "", ""


def ingress_yaml(namespace: str, mode: str, host: str, cert: str) -> str:
    if mode == "https":
        listen = '[{"HTTP":80},{"HTTPS":443}]'
        extra = (
            '    alb.ingress.kubernetes.io/ssl-redirect: "443"\n'
            f"    alb.ingress.kubernetes.io/certificate-arn: {json.dumps(cert)}\n"
        )
        rule_prefix = f"    - host: {json.dumps(host)}\n      http:\n"
    else:
        listen = '[{"HTTP":80}]'
        extra = ""
        rule_prefix = "    - http:\n"
    return f"""apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: nivaran-app
  namespace: {namespace}
  annotations:
    alb.ingress.kubernetes.io/scheme: internet-facing
    alb.ingress.kubernetes.io/target-type: ip
    alb.ingress.kubernetes.io/listen-ports: '{listen}'
{extra}    alb.ingress.kubernetes.io/healthcheck-path: /api/v1/system/live
    alb.ingress.kubernetes.io/healthcheck-protocol: HTTP
    alb.ingress.kubernetes.io/success-codes: "200"
    alb.ingress.kubernetes.io/load-balancer-attributes: idle_timeout.timeout_seconds=120
    alb.ingress.kubernetes.io/target-group-attributes: deregistration_delay.timeout_seconds=10
    alb.ingress.kubernetes.io/manage-backend-security-group-rules: "true"
spec:
  ingressClassName: alb
  rules:
{rule_prefix}        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: nivaran-app
                port:
                  name: http
"""


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-dir", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--env-file", default=".env.local")
    parser.add_argument("--image", required=True)
    parser.add_argument("--namespace", default="nivaran")
    parser.add_argument("--alb-mode", default="auto")
    parser.add_argument("--alb-host", default="")
    parser.add_argument("--alb-cert-arn", default="")
    parser.add_argument("--aws-region", default="ap-south-1")
    args = parser.parse_args()

    base_dir = Path(args.base_dir)
    out_dir = Path(args.out_dir)
    env_path = Path(args.env_file)
    if not base_dir.is_dir():
        die(f"base manifest directory not found: {base_dir}")
    if not env_path.exists():
        die(f"env file not found: {env_path}")

    if not re.fullmatch(r"[a-z0-9]([-a-z0-9]*[a-z0-9])?", args.namespace):
        die("namespace must be a valid DNS label")
    image = args.image.strip()
    if not re.fullmatch(
        r"[A-Za-z0-9][A-Za-z0-9._/-]*(?::[A-Za-z0-9._-]+|@sha256:[0-9a-f]{64})",
        image,
    ):
        die("IMAGE must be a valid image URI or image@sha256:<64 hex digest>")

    env = load_env_file(env_path)
    supabase_url = setting(env, "NEXT_PUBLIC_SUPABASE_URL")
    supabase_anon = setting(env, "NEXT_PUBLIC_SUPABASE_ANON_KEY")
    if not supabase_url or not is_http_url(supabase_url):
        die("NEXT_PUBLIC_SUPABASE_URL must be set to an http(s) URL in the env file")
    if not supabase_anon:
        die("NEXT_PUBLIC_SUPABASE_ANON_KEY must be set in the env file")

    mode, host, cert = resolve_alb(args)
    base_url = setting(env, "NEXT_PUBLIC_BASE_URL")
    if not base_url:
        base_url = f"https://{host}" if mode == "https" else "http://localhost:3000"
    if not is_http_url(base_url):
        die("NEXT_PUBLIC_BASE_URL must start with https:// or http://")

    flag_values: dict[str, str] = {}
    for key in FLAG_KEYS:
        default = PUBLIC_FLAGS.get(key, "")
        if key == "RESOLUTION_ENABLED":
            default = "true"
        elif key == "RESOLUTION_TRAINING":
            default = ""
        elif key in ("NIVARAN_HOSTED_DEMO", "LANGFUSE_PUBLIC_TRACES", "STAFF_SWITCHER"):
            default = "false"
        value = setting(env, key, default)
        if key == "RESOLUTION_TRAINING":
            if value == "local":
                die("RESOLUTION_TRAINING=local is not allowed on a deployed server")
            if value not in ("", "hosted-demo"):
                die("RESOLUTION_TRAINING must be empty or hosted-demo")
        elif value not in ("true", "false"):
            die(f"{key} must be true or false")
        flag_values[key] = value

    langfuse_base = setting(env, "LANGFUSE_BASEURL", "https://cloud.langfuse.com")
    if not is_http_url(langfuse_base):
        die("LANGFUSE_BASEURL must start with https:// or http://")
    langfuse_project = setting(env, "LANGFUSE_PROJECT_ID", "")
    langfuse_session = setting(env, "LANGFUSE_SESSION_ID", "")
    clerk_pk = setting(env, "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "")
    otel_service = setting(env, "OTEL_SERVICE_NAME", "nivaranos")

    base_config = (base_dir / "configmap.yaml").read_text(encoding="utf-8")
    overrides = {
        "NEXT_PUBLIC_BASE_URL": base_url,
        "NEXT_PUBLIC_SUPABASE_URL": supabase_url,
        "NEXT_PUBLIC_SUPABASE_ANON_KEY": supabase_anon,
        "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY": clerk_pk,
        "LANGFUSE_BASEURL": langfuse_base,
        "LANGFUSE_PROJECT_ID": langfuse_project,
        "LANGFUSE_SESSION_ID": langfuse_session,
        "OTEL_SERVICE_NAME": otel_service,
        "MAINTENANCE_URL": (
            f"http://nivaran-app.{args.namespace}.svc.cluster.local"
            "/api/v1/system/maintenance"
        ),
    }
    overrides.update(flag_values)
    # Only an explicit shell environment value overrides the in-cluster OTel
    # endpoint; a localhost value in .env.local is wrong inside Kubernetes.
    if "OTEL_EXPORTER_OTLP_ENDPOINT" in os.environ:
        overrides["OTEL_EXPORTER_OTLP_ENDPOINT"] = os.environ[
            "OTEL_EXPORTER_OTLP_ENDPOINT"
        ].strip()

    rendered_config = base_config
    for key, value in overrides.items():
        rendered_config = replace_scalar(rendered_config, key, value)

    out_dir.mkdir(parents=True, exist_ok=True)
    for src in sorted(base_dir.iterdir()):
        if not src.is_file():
            continue
        target = out_dir / src.name
        if src.name == "configmap.yaml":
            target.write_text(rendered_config, encoding="utf-8")
        elif src.name == "deployment.yaml":
            target.write_text(
                replace_image(src.read_text(encoding="utf-8"), image, src.name),
                encoding="utf-8",
            )
        elif src.name == "maintenance-cronjob.yaml":
            target.write_text(
                replace_image(src.read_text(encoding="utf-8"), image, src.name),
                encoding="utf-8",
            )
        elif src.name == "ingress.yaml":
            target.write_text(
                ingress_yaml(args.namespace, mode, host, cert), encoding="utf-8"
            )
        else:
            text = src.read_text(encoding="utf-8")
            text = re.sub(
                r"^([ \t]*namespace:[ \t]*)nivaran[ \t]*$",
                lambda match: f"{match.group(1)}{args.namespace}",
                text,
                flags=re.MULTILINE,
            )
            if src.name == "namespace.yaml":
                text = re.sub(
                    r"^([ \t]*name:[ \t]*)nivaran[ \t]*$",
                    lambda match: f"{match.group(1)}{args.namespace}",
                    text,
                    count=1,
                    flags=re.MULTILINE,
                )
            target.write_text(text, encoding="utf-8")

    host_note = f", host={host}" if host else ", catch-all host"
    sys.stderr.write(
        f"[nivaran-manifests] Rendered deploy/k8s to {out_dir}: "
        f"namespace={args.namespace}, mode={mode}{host_note}, image={image}\n"
    )


if __name__ == "__main__":
    main()
