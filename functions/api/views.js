import { ensureSchema } from "./_db.js";
import { recordVisit } from "./_visit.js";

// 东八区日期（YYYY-MM-DD），用于按天累计浏览量
function dayKey(ms) {
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const postId = url.searchParams.get("id");

  if (!postId) return new Response("Missing id", { status: 400 });

  try {
    await ensureSchema(env);
    // 累加阅读量
    await env.DB.prepare("UPDATE posts SET views = views + 1 WHERE id = ?").bind(postId).run();
    // 按天累计浏览量（后台「近 30 天浏览量」折线图数据源）
    try {
      await env.DB.prepare(
        "INSERT INTO view_stats (day, views) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET views = views + 1"
      ).bind(dayKey(Date.now())).run();
    } catch (e) {}
    // 记录文章访问来源（复用本次阅读请求，不额外发请求；不阻塞响应）
    try {
      const task = recordVisit(env, request, `/#/post/${postId}`);
      if (context.waitUntil) context.waitUntil(task);
    } catch (e) {}
    // 查询并返回最新阅读量
    const result = await env.DB.prepare("SELECT views FROM posts WHERE id = ?").bind(postId).first();
    const views = result ? result.views : 0;

    return new Response(JSON.stringify({ views }), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
