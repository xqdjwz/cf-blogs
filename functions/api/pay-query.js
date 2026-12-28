// 查询订单支付状态：GET /api/pay-query?orderId=xxx
// 前端扫码后轮询此接口；若异步通知尚未到达，会主动查一次支付宝兜底
import { queryOrder } from "./_alipay.js";
import { ensureSchema, PAY_EXPIRE_MS, expireStaleOrders } from "./_db.js";

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const orderId = url.searchParams.get("orderId");
  if (!orderId) return new Response("Missing orderId", { status: 400 });

  try {
    await ensureSchema(env);
    await expireStaleOrders(env);
    const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(orderId).first();
    if (!order) return new Response(JSON.stringify({ paid: false }), { headers: { "Content-Type": "application/json" } });

    const expiresAt = order.created_at ? Number(order.created_at) + PAY_EXPIRE_MS : 0;

    if (order.status === "paid") {
      return new Response(JSON.stringify({ paid: true, postId: order.post_id, token: order.access_token }), {
        headers: { "Content-Type": "application/json" }
      });
    }
    if (order.status === "expired" || (order.status === "pending" && expiresAt && Date.now() > expiresAt)) {
      if (order.status !== "expired") {
        await env.DB.prepare("UPDATE orders SET status='expired' WHERE id=? AND status='pending'").bind(orderId).run().catch(() => {});
      }
      return new Response(JSON.stringify({ paid: false, expired: true, expiresAt }), {
        headers: { "Content-Type": "application/json" }
      });
    }

    // 兜底：主动查一次支付宝交易状态（防止异步通知延迟或未送达）
    const cfgRows = await env.DB.prepare(
      "SELECT key, value FROM config WHERE key IN ('alipay_app_id','alipay_private_key','alipay_public_key','alipay_gateway')"
    ).all();
    const cfg = {};
    cfgRows.results.forEach(r => { cfg[r.key] = r.value; });

    if (cfg.alipay_app_id && order.channel === "alipay") {
      const result = await queryOrder(cfg, orderId).catch(() => null);
      if (result && result.status === "TRADE_SUCCESS") {
        await env.DB.prepare(
          "UPDATE orders SET status='paid', trade_no=?, paid_at=? WHERE id=? AND status!='paid'"
        ).bind(result.tradeNo || "", Date.now(), orderId).run();
        return new Response(JSON.stringify({ paid: true, postId: order.post_id, token: order.access_token }), {
          headers: { "Content-Type": "application/json" }
        });
      }
    }

    return new Response(JSON.stringify({ paid: false, expired: false, expiresAt }), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
