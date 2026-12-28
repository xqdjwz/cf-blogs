// 创建支付宝当面付订单：POST /api/pay  body: { postId }
// 返回 { orderId, qrCode, amount }，前端用 qrCode 生成二维码供用户扫码支付
import { ensureSchema, getClientIP } from "./_db.js";
import { createQrOrder } from "./_alipay.js";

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
      "SELECT key, value FROM config WHERE key IN ('alipay_app_id','alipay_private_key','alipay_public_key','alipay_gateway')"
    ).all();
    const cfg = {};
    cfgRows.results.forEach(r => { cfg[r.key] = r.value; });

    if (!cfg.alipay_app_id || !cfg.alipay_private_key || !cfg.alipay_public_key) {
      return new Response("站点尚未配置支付宝当面付参数，请先在后台填写 APPID / 密钥", { status: 500 });
    }

    // 清理该文章过期未支付的订单（超过30分钟）
    await env.DB.prepare(
      "UPDATE orders SET status='expired' WHERE post_id=? AND status='pending' AND created_at < ?"
    ).bind(postId, Date.now() - 30 * 60000).run().catch(() => {});

    const id = randHex(16);
    const token = randHex(24);
    const url = new URL(request.url);
    const base = `${url.protocol}//${url.host}`;

    await env.DB.prepare(
      "INSERT INTO orders (id, post_id, amount_cents, channel, status, access_token, created_at, ip) VALUES (?, ?, ?, 'alipay', 'pending', ?, ?, ?)"
    ).bind(id, postId, post.price_cents, token, Date.now(), getClientIP(request)).run();

    const result = await createQrOrder(cfg, {
      id,
      amount: post.price_cents,
      subject: post.title,
      notifyUrl: `${base}/api/pay-notify`,
    });

    return new Response(JSON.stringify({
      orderId: id,
      qrCode: result.qrCode,
      amount: post.price_cents,
    }), { headers: { "Content-Type": "application/json" } });

  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
