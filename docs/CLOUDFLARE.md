# Cloudflare Proxy deployment

The supported path is browser HTTPS → Cloudflare HTTPS → nginx → Express on
127.0.0.1:3000. The public hostname stays `dwelltogether.bloomintoyou.org` and
`APP_ORIGIN` stays `https://dwelltogether.bloomintoyou.org`.

## Cloudflare settings

- Enable Proxy (orange cloud) for the site's DNS record.
- Set SSL/TLS encryption mode to **Full (strict)**. Keep the origin's valid
  Let's Encrypt certificate and its renewal enabled. Flexible uses HTTP to the
  origin and loops against this site's HTTP-to-HTTPS redirect.
- Keep `/api/*` out of forced caching rules: use **Bypass cache** if custom cache
  rules are present. APIs already return `Cache-Control: no-store`; Cloudflare's
  default cache behavior respects it. Static JS/CSS can use normal caching.

## nginx visitor addresses

Install the trusted-address snippet before enabling the repository's nginx
template:

```sh
sudo install -m 644 deploy/cloudflare-realip.conf /etc/nginx/snippets/dwelltogether-cloudflare-realip.conf
```

Include it inside the existing HTTPS server block, retaining Certbot's TLS
directives. Do not replace a configured HTTPS site with the initial HTTP-only
bootstrap template in `deploy/nginx.conf`.

```nginx
include /etc/nginx/snippets/dwelltogether-cloudflare-realip.conf;
```

The snippet trusts only Cloudflare's published IPv4/IPv6 networks and restores
`$remote_addr` using `CF-Connecting-IP`. Direct connections cannot forge that
header. nginx overwrites `X-Real-IP` and `X-Forwarded-For` with `$remote_addr`, and
`X-Forwarded-Proto` with `$scheme`. Express's existing `trust proxy = 1` then
trusts its single nginx hop, so secure cookies and per-visitor limits work
through Cloudflare. Do not forward raw visitor-supplied IP headers or increase
Express's trusted hop count to account for Cloudflare.

Compare `deploy/cloudflare-realip.conf` with the official lists periodically and
before deployment, update it when the networks change, reinstall, then validate
and reload nginx:

```sh
sudo nginx -t
sudo systemctl reload nginx
curl -f -i https://dwelltogether.bloomintoyou.org/api/health
```

Expect HTTP 200, `server: cloudflare`, a `cf-ray` header and
`Cache-Control: no-store`. Verify login, an authenticated API and logout over
the public HTTPS hostname. nginx access logs should show visitor addresses,
rather than Cloudflare node addresses. Application data requires no migration.

References: [Cloudflare visitor IPs](https://developers.cloudflare.com/support/troubleshooting/restoring-visitor-ips/restoring-original-visitor-ips/),
[IPv4 networks](https://www.cloudflare.com/ips-v4/),
[IPv6 networks](https://www.cloudflare.com/ips-v6/),
[Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/).
