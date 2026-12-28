// 动态站点地图（XML）：GET /sitemap.xml
// 站点路由为 hash 模式（/#/post/{id}），这里把首页、静态页面与全部已发布文章一并输出，
// 方便搜索引擎与站长工具抓取。列表按日期倒序。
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

export async function onRequestGet(context) {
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
