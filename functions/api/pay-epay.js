// 创建易支付订单：POST /api/pay-epay  body: { postId, payType }
// payType 可选 alipay（支付宝）/ wxpay（微信支付），未传默认 alipay。
// 返回 { orderId, redirectUrl, amount }，前端在新窗口打开 redirectUrl 完成支付，随后轮询 /api/pay-query
import { buildPayUrl } from "./_epay.js";
import { ensureSchema, getClientIP, PAY_EXPIRE_MS, expireStaleOrders, enforceOrderLimit } from "./_db.js";

function randHex(n = 16) {
  return [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");
}

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    await ensureSchema(env);
    const { postId, payType } = await request.json();
    if (!postId) return new Response("Missing postId", { status: 400 });
    const type = payType === "wxpay" ? "wxpay" : "alipay";

    const post = await env.DB.prepare("SELECT id, title, price_cents, status FROM posts WHERE id = ?").bind(postId).first();
    if (!post || post.status !== "publish") return new Response("文章不存在", { status: 404 });
    if (!post.price_cents || post.price_cents <= 0) return new Response("该文章无需付费", { status: 400 });

    const cfgRows = await env.DB.prepare(
      "SELECT key, value FROM config WHERE key IN ('epay_enabled','epay_api_url','epay_pid','epay_key','epay_alipay_enabled','epay_wxpay_enabled')"
    ).all();
    const cfg = {};
    cfgRows.results.forEach(r => { cfg[r.key] = r.value; });

    if (cfg.epay_enabled !== "1" || !cfg.epay_api_url || !cfg.epay_pid || !cfg.epay_key) {
      return new Response("站点尚未配置易支付参数", { status: 500 });
    }
    if (type === "alipay" && cfg.epay_alipay_enabled === "0") {
      return new Response("站点未开启易支付-支付宝支付", { status: 400 });
    }
    if (type === "wxpay" && cfg.epay_wxpay_enabled === "0") {
      return new Response("站点未开启易支付-微信支付", { status: 400 });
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
      "INSERT INTO orders (id, post_id, amount_cents, channel, status, access_token, created_at, ip, pay_type) VALUES (?, ?, ?, 'epay', 'pending', ?, ?, ?, ?)"
    ).bind(id, postId, post.price_cents, token, now, clientIp, type).run().catch(async () => {
      // 兼容尚未补齐 ip / pay_type 字段的旧表
      await env.DB.prepare(
        "INSERT INTO orders (id, post_id, amount_cents, channel, status, access_token, created_at) VALUES (?, ?, ?, 'epay', 'pending', ?, ?)"
      ).bind(id, postId, post.price_cents, token, now).run();
    });

    const redirectUrl = buildPayUrl(cfg, {
      id,
      amount: post.price_cents,
      subject: post.title,
      type: type,
      notifyUrl: `${base}/api/pay-epay-notify`,
      returnUrl: `${base}/#/post/${postId}`,
    });

    return new Response(JSON.stringify({ orderId: id, redirectUrl, amount: post.price_cents, expiresAt }), {
      headers: { "Content-Type": "application/json" }
    });

  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
