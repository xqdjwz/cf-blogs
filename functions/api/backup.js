// 数据备份：GET /api/backup  （管理员鉴权）
// 导出 JSON 文件：全站配置 config、文章列表与正文 content_md、订单 orders。
// 说明：R2 中上传的图片文件不包含在此 JSON 中（R2 图片需在 Cloudflare 控制台另行下载/保留）。
import { verifyPassword } from "./_auth.js";
import { ensureSchema } from "./_db.js";

export async function onRequestGet(context) {
  const { request, env } = context;
  const authHeader = request.headers.get("Authorization");
  if (!(await verifyPassword(authHeader, env))) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    await ensureSchema(env);

    const cfgRows = await env.DB.prepare("SELECT key, value FROM config").all();
    const cfg = {};
    (cfgRows.results || []).forEach(r => { cfg[r.key] = r.value; });

    let posts = [];
    try {
      posts = (await env.DB.prepare(
        "SELECT id, title, summary, date, category, cover, series, layout_mode, status, weight, views, price_cents, is_pinned, tags, content_md FROM posts ORDER BY date DESC"
      ).all()).results || [];
    } catch (e) {
      posts = (await env.DB.prepare(
        "SELECT id, title, summary, date, category, cover, series, layout_mode, status, weight, views FROM posts ORDER BY date DESC"
      ).all()).results || [];
    }

    let orders = [];
    try {
      orders = (await env.DB.prepare(
        "SELECT id, post_id, amount_cents, channel, status, trade_no, access_token, created_at, paid_at, ip, pay_type FROM orders ORDER BY created_at DESC"
      ).all()).results || [];
    } catch (e) {
      orders = (await env.DB.prepare(
        "SELECT id, post_id, amount_cents, channel, status, trade_no, access_token, created_at, paid_at FROM orders ORDER BY created_at DESC"
      ).all()).results || [];
    }

    const now = new Date();
    const pad = n => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

    const payload = {
      exported_at: now.toISOString(),
      version: 1,
      config: cfg,
      posts,
      orders,
    };

    return new Response(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="blogs-backup-${stamp}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
