// 创建 Stripe Checkout Session：POST /api/pay-stripe  body: { postId }
// 返回 { orderId, redirectUrl, amount }，前端在新窗口打开 redirectUrl（Stripe 官方收银台）完成支付
import { ensureSchema, getClientIP } from "./_db.js";
import { createCheckoutSession } from "./_stripe.js";

function randHex(n = 16) {
  return [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");
}

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    await ensureSchema(env);
    const { postId } = await request.json();
    if (!postId) return new Response("Missing postId", { status: 400 });

    const post = await env.DB.prepare("SELECT id, title, price_cents, status FROM posts WHERE id = ?").bind(postId).first();
    if (!post || post.status !== "publish") return new Response("文章不存在", { status: 404 });
    if (!post.price_cents || post.price_cents <= 0) return new Response("该文章无需付费", { status: 400 });

    const cfgRows = await env.DB.prepare(
      "SELECT key, value FROM config WHERE key IN ('stripe_enabled','stripe_secret_key','stripe_webhook_secret')"
    ).all();
    const cfg = {};
    cfgRows.results.forEach(r => { cfg[r.key] = r.value; });

    if (cfg.stripe_enabled !== "1" || !cfg.stripe_secret_key) {
      return new Response("站点尚未启用 Stripe 支付", { status: 500 });
    }

    await env.DB.prepare(
      "UPDATE orders SET status='expired' WHERE post_id=? AND status='pending' AND created_at < ?"
    ).bind(postId, Date.now() - 30 * 60000).run().catch(() => {});

    const id = randHex(16);
    const token = randHex(24);
    const url = new URL(request.url);
    const base = `${url.protocol}//${url.host}`;

    await env.DB.prepare(
      "INSERT INTO orders (id, post_id, amount_cents, channel, status, access_token, created_at, ip) VALUES (?, ?, ?, 'stripe', 'pending', ?, ?, ?)"
    ).bind(id, postId, post.price_cents, token, Date.now(), getClientIP(request)).run();

    const result = await createCheckoutSession(cfg, {
      id,
      amount: post.price_cents,
      subject: post.title,
      currency: "cny",
      successUrl: `${base}/#/post/${postId}?stripe=success`,
      cancelUrl: `${base}/#/post/${postId}?stripe=cancel`,
    });

    return new Response(JSON.stringify({ orderId: id, redirectUrl: result.redirect, amount: post.price_cents }), {
      headers: { "Content-Type": "application/json" }
    });

  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
