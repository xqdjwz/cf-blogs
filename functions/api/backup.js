// 数据备份：GET /api/backup  （管理员鉴权）导出 JSON 文件
// 恢复备份：POST /api/backup （管理员鉴权）上传 GET 导出的 JSON 文件，按 ID/键名覆盖恢复配置、文章与订单
// 说明：R2 中上传的图片文件不包含在此 JSON 中（R2 图片需在 Cloudflare 控制台另行下载/保留）。
// 恢复时不会覆盖后台密码 admin_password，避免恢复旧备份后无法登录后台。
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

export async function onRequestPost(context) {
  const { request, env } = context;
  const authHeader = request.headers.get("Authorization");
  if (!(await verifyPassword(authHeader, env))) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    await ensureSchema(env);
    let payload;
    try {
      payload = await request.json();
    } catch (e) {
      return new Response("备份文件不是有效的 JSON", { status: 400 });
    }
    if (!payload || typeof payload !== "object") {
      return new Response("备份文件格式不正确", { status: 400 });
    }

    const config = (payload.config && typeof payload.config === "object" && !Array.isArray(payload.config)) ? payload.config : {};
    const posts = Array.isArray(payload.posts) ? payload.posts : [];
    const orders = Array.isArray(payload.orders) ? payload.orders : [];

    if (Object.keys(config).length === 0 && posts.length === 0 && orders.length === 0) {
      return new Response("备份文件为空或格式不正确", { status: 400 });
    }

    const stmts = [];
    let restoredConfig = 0, restoredPosts = 0, restoredOrders = 0;

    const configStmt = env.DB.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
    for (const [key, value] of Object.entries(config)) {
      if (key === "admin_password") continue;
      stmts.push(configStmt.bind(String(key), value === null || value === undefined ? "" : String(value)));
      restoredConfig += 1;
    }

    const postStmt = env.DB.prepare(
      "INSERT OR REPLACE INTO posts (id, title, summary, date, category, cover, series, layout_mode, status, weight, views, content_text, price_cents, is_pinned, tags, content_md) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    );
    for (const p of posts) {
      if (!p || !p.id) continue;
      const md = String(p.content_md || "");
      const contentText = md
        .replace(/<!--paywall-->/gi, " ")
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/[#>*_`~\-\[\]()!]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 20000);
      stmts.push(postStmt.bind(
        String(p.id),
        p.title ? String(p.title) : String(p.id),
        p.summary ? String(p.summary) : "",
        p.date ? String(p.date) : new Date().toISOString().split("T")[0],
        p.category || "未分类",
        p.cover || "",
        p.series || "默认系列",
        p.layout_mode || "standard",
        p.status || "publish",
        parseInt(p.weight) || 0,
        parseInt(p.views) || 0,
        contentText,
        Math.max(0, parseInt(p.price_cents) || 0),
        p.is_pinned ? 1 : 0,
        typeof p.tags === "string" ? p.tags.slice(0, 500) : "",
        md.slice(0, 200000)
      ));
      restoredPosts += 1;
    }

    const orderStmt = env.DB.prepare(
      "INSERT OR REPLACE INTO orders (id, post_id, amount_cents, channel, status, trade_no, access_token, created_at, paid_at, ip, pay_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    );
    for (const o of orders) {
      if (!o || !o.id) continue;
      stmts.push(orderStmt.bind(
        String(o.id),
        String(o.post_id || ""),
        parseInt(o.amount_cents) || 0,
        o.channel || "alipay",
        o.status || "pending",
        o.trade_no || "",
        o.access_token || "",
        o.created_at ?? Date.now(),
        o.paid_at ?? null,
        o.ip || "",
        o.pay_type || ""
      ));
      restoredOrders += 1;
    }

    // D1 单次 batch 语句数有限，分批提交
    for (let i = 0; i < stmts.length; i += 40) {
      await env.DB.batch(stmts.slice(i, i + 40));
    }

    return new Response(JSON.stringify({
      success: true,
      restored: { config: restoredConfig, posts: restoredPosts, orders: restoredOrders },
    }), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
