// 创建 HashPay 订单：POST /api/pay-hashpay  body: { postId }
// 返回 { orderId, redirectUrl, amount }，前端在新窗口打开 redirectUrl 完成支付，随后轮询 /api/pay-query
import { ensureSchema, getClientIP, PAY_EXPIRE_MS, expireStaleOrders, enforceOrderLimit } from "./_db.js";
import { createOrder } from "./_hashpay.js";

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
      "SELECT key, value FROM config WHERE key IN ('hashpay_enabled','hashpay_api_url','hashpay_merchant_id','hashpay_api_key','hashpay_currency')"
    ).all();
    const cfg = {};
    cfgRows.results.forEach(r => { cfg[r.key] = r.value; });

    if (cfg.hashpay_enabled !== "1" || !cfg.hashpay_api_url || !cfg.hashpay_merchant_id || !cfg.hashpay_api_key) {
      return new Response("站点尚未配置 HashPay 参数", { status: 500 });
    }

    // 先把超过 5 分钟未支付的 pending 订单标记为过期
    await expireStaleOrders(env);

    // 同一 IP 下单限制：已有未过期待支付订单 / 10 分钟内下单过多时拒绝
    const clientIp = getClientIP(request);
    const limitErr = await enforceOrderLimit(env, clientIp);
    if (limitErr) return new Response(limitErr, { status: 429 });

    const now = Date.now();
    const expiresAt = now + PAY_EXPIRE_MS;

    const id = randHex(16);
    const token = randHex(24);
    const url = new URL(request.url);
    const base = `${url.protocol}//${url.host}`;

    await env.DB.prepare(
      "INSERT INTO orders (id, post_id, amount_cents, channel, status, access_token, created_at, ip) VALUES (?, ?, ?, 'hashpay', 'pending', ?, ?, ?)"
    ).bind(id, postId, post.price_cents, token, now, clientIp).run();

    const result = await createOrder(cfg, {
      id,
      amount: post.price_cents,
      subject: post.title,
      returnUrl: `${base}/#/post/${postId}`,
    });

    return new Response(JSON.stringify({ orderId: id, redirectUrl: result.redirect, amount: post.price_cents, expiresAt }), {
      headers: { "Content-Type": "application/json" }
    });

  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
