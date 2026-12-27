// 获取文章正文（处理付费墙拆分）：GET /api/post-content?id=xxx&token=yyy
// 返回 { content, locked, price_cents, title, date, category, tags }
// - 若文章免费（price_cents<=0）：直接返回完整正文，locked=false
// - 若文章付费：按 <!--paywall--> 分隔符拆出免费预览部分；
//   当 token 对应一笔该文章已支付订单时，一并返回付费部分，locked=false；
//   否则只返回免费预览部分，locked=true，由前端渲染付费墙
// 额外返回的 title/date/category/tags 为文章元数据，供前端详情页展示标题区信息、标签与设置 document.title，
// 与是否付费解锁无关（元数据不属于需要付费才能查看的内容）。
export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  const token = url.searchParams.get("token") || "";
  if (!id) return new Response("Missing id", { status: 400 });

  try {
    const post = await env.DB.prepare("SELECT id, title, date, category, tags, price_cents, status FROM posts WHERE id = ?").bind(id).first();
    if (!post) return new Response("文章不存在", { status: 404 });

    // 取 R2 域名以拉取原始 .md
    let r2Domain = "";
    try {
      const row = await env.DB.prepare("SELECT value FROM config WHERE key = 'site_r2_domain'").first();
      if (row && row.value) r2Domain = row.value.trim();
    } catch (e) {}
    const base = r2Domain || url.origin;
    const mdRes = await fetch(`${base}/posts/${id}.md`);
    if (!mdRes.ok) return new Response("正文获取失败", { status: 502 });
    const raw = await mdRes.text();

    const priceCents = post.price_cents || 0;
    const meta = {
      title: post.title || "",
      date: post.date || "",
      category: post.category || "",
      tags: post.tags || "",
    };

    if (priceCents <= 0) {
      return new Response(JSON.stringify({ content: raw, locked: false, price_cents: 0, ...meta }), {
        headers: { "Content-Type": "application/json" }
      });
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
      return new Response(JSON.stringify({ content: full, locked: false, price_cents: priceCents, ...meta }), {
        headers: { "Content-Type": "application/json" }
      });
    }

    return new Response(JSON.stringify({ content: freePart, locked: true, price_cents: priceCents, ...meta }), {
      headers: { "Content-Type": "application/json" }
    });

  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
