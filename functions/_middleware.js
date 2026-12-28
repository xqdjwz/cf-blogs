// Pages Functions 中间件：处理 /sitemap.xml 与 /robots.txt。
// 说明：Cloudflare Pages 的函数文件名带点（functions/sitemap.xml.js）不会按预期注册成 /sitemap.xml 路由，
// 所以统一放在中间件里按路径分发，其余请求直接交给 Pages 静态资源 / API 函数处理。
import { ensureSchema } from "./api/_db.js";

function escapeXml(str) {
  return String(str ?? "").replace(/[<>&'"]/g, c => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    '"': "&quot;",
  }[c]));
}

async function handleSitemapXml(context) {
  const { request, env } = context;
  const origin = new URL(request.url).origin;

  const entries = [
    { loc: `${origin}/`, lastmod: "" },
    { loc: `${origin}/privacy.html`, lastmod: "" },
    { loc: `${origin}/disclaimer.html`, lastmod: "" },
    { loc: `${origin}/sitemap.html`, lastmod: "" },
  ];

  try {
    await ensureSchema(env);
    const { results } = await env.DB.prepare(
      "SELECT id, date FROM posts WHERE status = 'publish' ORDER BY date DESC"
    ).all();
    (results || []).forEach(post => {
      entries.push({
        loc: `${origin}/#/post/${encodeURIComponent(post.id)}`,
        lastmod: post.date || "",
      });
    });
  } catch (e) {}

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries.map(e => {
      const lastmod = e.lastmod ? `<lastmod>${escapeXml(e.lastmod)}</lastmod>` : "";
      return `  <url><loc>${escapeXml(e.loc)}</loc>${lastmod}</url>`;
    }),
    "</urlset>",
    "",
  ].join("\n");

  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=600",
    },
  });
}

function handleRobotsTxt(context) {
  const origin = new URL(context.request.url).origin;
  const body = `User-agent: *\nAllow: /\nDisallow: /admin.html\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`;
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.pathname === "/sitemap.xml") return handleSitemapXml(context);
  if (url.pathname === "/robots.txt") return handleRobotsTxt(context);
  return context.next();
}
