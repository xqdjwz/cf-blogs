# English Deployment Guide

Deploy **Eyes Blog** on Cloudflare Pages in 3 steps — no server, no command line, no manual SQL.

## 1. Fork this repository
Click **Fork** at the top right of the GitHub page.

## 2. Create Cloudflare resources
1. Cloudflare Dashboard → **Storage & Databases → D1** → create a database (e.g. `blog-db`).
2. **Storage & Databases → R2** → create a bucket (e.g. `blog-images`) for images.
   Optional: bind a custom domain to the bucket (e.g. `https://images.example.com`).

## 3. Create the Pages project
1. Cloudflare Dashboard → **Workers & Pages → Create → Pages → Connect to Git**, choose your forked repo.
2. Leave build command / output directory empty → **Save and Deploy**.
3. Open the project **Settings**:
   - **Bindings → D1 database**: variable name `DB`, select `blog-db`.
   - **Bindings → R2 bucket**: variable name `MY_BUCKET` (recommended; other names such as `blog-images` are also auto-detected), select `blog-images`.
   - **Environment variables**: add `ADMIN_PASSWORD` (your admin password, required).
4. Go to **Deployments** → **Retry deployment** so bindings take effect.

## Done
- Frontend: `https://<project>.pages.dev/`
- Admin: `https://<project>.pages.dev/admin.html` (log in with `ADMIN_PASSWORD`)
- Configure title, categories/series, R2 image domain, copyright and more in **站点全局配置**.

> Database tables are created automatically on the first request — no SQL migration needed.
> Without the R2 binding, article content is stored in D1 (`content_md`); only image upload requires R2.

## FAQ
- **Forgot admin password?** Change `ADMIN_PASSWORD` in Pages environment variables and redeploy; or delete the `admin_password` row in D1 `config` table.
- **sitemap**: `/sitemap.xml` and `/robots.txt` are served by `functions/_middleware.js`; redeploy after updating code.
- **Epay / Alipay / WeChat**: configure in Admin → 支付设置; notification URL is `https://your-domain/api/pay-epay-notify`.

Full changelog: [CHANGELOG.md](./CHANGELOG.md)
