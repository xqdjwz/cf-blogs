// HashPay 回调通知：POST /api/pay-hashpay-notify
// 校验签名成功且状态为已支付后，将对应订单标记为已支付
import { verifyNotify, ack } from "./_hashpay.js";

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const ct = request.headers.get("content-type") || "";
    let p = {};
    if (ct.includes("json")) {
      p = await request.json().catch(() => ({}));
    } else {
      p = Object.fromEntries(await request.formData());
    }

    const cfgRows = await env.DB.prepare(
      "SELECT key, value FROM config WHERE key IN ('hashpay_api_key','hashpay_merchant_id')"
    ).all();
    const cfg = {};
    cfgRows.results.forEach(r => { cfg[r.key] = r.value; });

    const v = await verifyNotify(cfg, p).catch(() => null);
    if (!v) return new Response("fail", { status: 400 });

    const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ? AND channel = 'hashpay'").bind(v.id).first();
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
