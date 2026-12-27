// 易支付异步通知回调：GET 或 POST /api/pay-epay-notify
// 校验签名成功且交易成功后，将对应订单标记为已支付
import { verifyNotify, ack } from "./_epay.js";

async function handleNotify(request, env) {
  const url = new URL(request.url);
  let p = {};

  if (request.method === "POST") {
    const ct = request.headers.get("content-type") || "";
    if (ct.includes("json")) {
      p = await request.json().catch(() => ({}));
    } else {
      p = Object.fromEntries(await request.formData());
    }
  } else {
    p = Object.fromEntries(url.searchParams);
  }

  const cfgRows = await env.DB.prepare(
    "SELECT key, value FROM config WHERE key IN ('epay_pid','epay_key')"
  ).all();
  const cfg = {};
  cfgRows.results.forEach(r => { cfg[r.key] = r.value; });

  const v = await verifyNotify(cfg, p).catch(() => null);
  if (!v) return new Response("fail", { status: 400 });

  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ? AND channel = 'epay'").bind(v.id).first();
  if (!order) return new Response("fail", { status: 404 });
  if (v.amount !== order.amount_cents) return new Response("金额不符", { status: 400 });

  if (order.status !== "paid") {
    await env.DB.prepare(
      "UPDATE orders SET status='paid', trade_no=?, paid_at=? WHERE id=? AND status!='paid'"
    ).bind(v.tradeNo || "", Date.now(), order.id).run();
  }

  return new Response(ack);
}

export async function onRequestPost(context) {
  try {
    return await handleNotify(context.request, context.env);
  } catch (err) {
    return new Response("fail", { status: 500 });
  }
}

export async function onRequestGet(context) {
  try {
    return await handleNotify(context.request, context.env);
  } catch (err) {
    return new Response("fail", { status: 500 });
  }
}
