#!/bin/sh
set -eu

cd "$(dirname "$0")"

if [ "$#" -ne 1 ]; then
  printf '用法  sh ./setup-https.sh collab.example.com\n' >&2
  exit 2
fi

domain=$(printf '%s' "$1" | LC_ALL=C tr 'A-Z' 'a-z')
case "$domain" in
  *[!a-z0-9.-]*)
    printf '请填写域名，例如 collab.example.com。\n' >&2
    exit 2
    ;;
esac
label='[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?'
if [ "${#domain}" -gt 253 ] || ! printf '%s' "$domain" | LC_ALL=C grep -Eq "^(${label}\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$"; then
  printf '请填写域名，例如 collab.example.com。\n' >&2
  exit 2
fi

if [ -f .env ]; then
  if ! grep -Fqx "NIUMA_DOMAIN=$domain" .env; then
    printf '当前 .env 已有配置。请核对 NIUMA_DOMAIN 后重试。\n' >&2
    exit 1
  fi
  printf '已使用原有 .env 配置。\n'
else
  owner_key=$(openssl rand -hex 32)
  (
    umask 077
    set -C
    printf 'NIUMA_DOMAIN=%s\nNIUMA_OWNER_KEY=%s\n' "$domain" "$owner_key" > .env
  )
  printf '已创建 .env，所有者口令保存在 NIUMA_OWNER_KEY。\n'
fi

printf '部署地址  https://%s\n' "$domain"
