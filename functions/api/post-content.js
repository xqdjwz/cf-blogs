// 获取文章正文（处理付费墙拆分）：GET /api/post-content?id=xxx&token=yyy
// 返回 { content, locked, price_cents, title, date, category, tags, summary }
// - 若文章免费（price_cents<=0）：直接返回完整正文，locked=false
// - 若文章付费：按 <!--paywall--> 分隔符拆出免费预览部分；
//   当 token 对应一笔该文章已支付订单时，一并返回付费部分，locked=false；
//   否则只返回免费预览部分，locked=true，由前端渲染付费墙
// 额外返回的 title/date/category/tags/summary 为文章元数据，供前端详情页展示标题区信息、标签与设置 document.title，
// 与是否付费解锁无关（元数据不属于需要付费才能查看的内容）。
//
// 后台编辑取原始 Markdown：GET /api/post-content?id=xxx&raw=1（需要 Authorization 管理员密码）
// 返回 { content, id, title, exists }。
//
// 正文读取顺序：D1 的 content_md 备份（发布/编辑时同步写入）→ R2 绑定直读 → D1 备份（超长截断场景）→ R2 公网自定义域名 HTTP 拉取。
// 优先用 D1 备份可避免“没有 R2 绑定期间保存的新正文被 R2 里旧对象覆盖”的问题；
// 同时 R2 绑定直读不依赖公网域名与 CORS，也不会把 404 的 HTML 兜底页当成正文。
import { verifyPassword } from "./_auth.js";
import { ensureSchema, getBucket } from "./_db.js";

async function loadMarkdown(env, id, post, url) {
  const d1md = post && typeof post.content_md === "string" ? post.content_md : "";
  // 1. D1 正文备份（未达到 20 万字符截断上限时直接使用）
  if (d1md && d1md.length < 200000) return d1md;

  // 2. R2 绑定直读
  const bucket = getBucket(env);
  if (bucket) {
    try {
      const obj = await bucket.get(`posts/${id}.md`);
      if (obj) return await obj.text();
    } catch (e) {}
  }

  // 3. D1 正文备份（超长被截断、且 R2 不可用时仍尽量返回）
  if (d1md) return d1md;

  // 4. 兜底：从 R2 自定义域名 HTTP 拉取
  let r2Domain = "";
  try {
    const row = await env.DB.prepare("SELECT value FROM config WHERE key = 'site_r2_domain'").first();
    if (row && row.value) r2Domain = row.value.trim();
  } catch (e) {}
  const base = (r2Domain || url.origin).replace(/\/$/, "");
  try {
    const mdRes = await fetch(`${base}/posts/${encodeURIComponent(id)}.md`, { cf: { cacheTtl: 0 } });
    if (mdRes.ok) {
      const ct = mdRes.headers.get("content-type") || "";
      // 未命中时 Pages 可能会回退返回 index.html（200 + text/html），必须排除
      if (!/text\/html/i.test(ct)) return await mdRes.text();
    }
  } catch (e) {}

  return null;
}

function jsonResponse(obj) {
  return new Response(JSON.stringify(obj), { headers: { "Content-Type": "application/json" } });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  const token = url.searchParams.get("token") || "";
  const rawMode = url.searchParams.get("raw");
  if (!id) return new Response("Missing id", { status: 400 });

  try {
    await ensureSchema(env);

    if (rawMode) {
      const authHeader = request.headers.get("Authorization");
      if (!(await verifyPassword(authHeader, env))) {
        return new Response("Unauthorized", { status: 401 });
      }
    }

    const post = await env.DB.prepare(
      "SELECT id, title, summary, date, category, tags, price_cents, status, content_md FROM posts WHERE id = ?"
    ).bind(id).first();
    if (!post) return new Response("文章不存在", { status: 404 });

    const raw = await loadMarkdown(env, id, post, url);

    if (rawMode) {
      return jsonResponse({
        id: post.id,
        title: post.title || "",
        content: raw || "",
        exists: raw !== null,
      });
    }

    if (raw === null) return new Response("正文获取失败", { status: 502 });

    const priceCents = post.price_cents || 0;
    const meta = {
      title: post.title || "",
      summary: post.summary || "",
      date: post.date || "",
      category: post.category || "",
      tags: post.tags || "",
    };

    if (priceCents <= 0) {
      return jsonResponse({ content: raw, locked: false, price_cents: 0, ...meta });
    }

    const markerIdx = raw.indexOf("<!--paywall-->");
    const freePart = markerIdx !== -1 ? raw.slice(0, markerIdx).trim() : "";
    const paidPart = markerIdx !== -1 ? raw.slice(markerIdx + "<!--paywall-->".length).trim() : raw;

    // 校验 token：对应该文章的一笔已支付订单
    let unlocked = false;
    if (token) {
      const order = await env.DB.prepare(
        "SELECT 1 FROM orders WHERE post_id = ? AND access_token = ? AND status = 'paid'"
      ).bind(id, token).first();
      unlocked = !!order;
    }

    if (unlocked) {
      const full = freePart ? `${freePart}\n\n${paidPart}` : paidPart;
      return jsonResponse({ content: full, locked: false, price_cents: priceCents, ...meta });
    }

    return jsonResponse({ content: freePart, locked: true, price_cents: priceCents, ...meta });

  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
