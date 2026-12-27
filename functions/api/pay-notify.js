// 支付宝异步通知回调：POST /api/pay-notify
// 验签成功且交易成功后，将对应订单标记为已支付
import { verifyNotify, ack } from "./_alipay.js";

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const ct = request.headers.get("content-type") || "";
    let p = {};
    if (ct.includes("json")) {
      p = await request.json();
    } else {
      p = Object.fromEntries(await request.formData());
    }

    const cfgRows = await env.DB.prepare(
      "SELECT key, value FROM config WHERE key IN ('alipay_app_id','alipay_private_key','alipay_public_key','alipay_gateway')"
    ).all();
    const cfg = {};
    cfgRows.results.forEach(r => { cfg[r.key] = r.value; });

    const v = await verifyNotify(cfg, p).catch(() => null);
    if (!v) return new Response("fail", { status: 400 });

    const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ? AND channel = 'alipay'").bind(v.id).first();
    if (!order) return new Response("fail", { status: 404 });
    if (v.amount !== order.amount_cents) return new Response("金额不符", { status: 400 });

    if (order.status !== "paid") {
      await env.DB.prepare(
        "UPDATE orders SET status='paid', trade_no=?, paid_at=? WHERE id=? AND status!='paid'"
      ).bind(v.tradeNo || "", Date.now(), order.id).run();
    }

    return new Response(ack);
  } catch (err) {
    return new Response("fail", { status: 500 });
  }
}
