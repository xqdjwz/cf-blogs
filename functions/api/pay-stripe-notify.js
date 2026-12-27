// Stripe Webhook：POST /api/pay-stripe-notify
// 需要在 Stripe Dashboard -> Webhook 中添加端点 {站点域名}/api/pay-stripe-notify，
// 监听 checkout.session.completed（以及 checkout.session.async_payment_succeeded）事件
import { verifyWebhookSignature } from "./_stripe.js";

export async function onRequestPost(context) {
  const { request, env } = context;

  try {
    const raw = await request.text();
    const sig = request.headers.get("Stripe-Signature") || "";

    const secretRow = await env.DB.prepare("SELECT value FROM config WHERE key = 'stripe_webhook_secret'").first();
    const secret = secretRow && secretRow.value;
    if (!secret) return new Response("Webhook secret not configured", { status: 500 });

    const ok = await verifyWebhookSignature(raw, sig, secret);
    if (!ok) return new Response("signature verification failed", { status: 400 });

    const event = JSON.parse(raw);

    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const session = event.data.object;
      const orderId = session.client_reference_id || (session.metadata && session.metadata.order_id);

      if (orderId) {
        const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ? AND channel = 'stripe'").bind(orderId).first();
        if (order && order.status !== "paid") {
          await env.DB.prepare(
            "UPDATE orders SET status='paid', trade_no=?, paid_at=? WHERE id=? AND status!='paid'"
          ).bind(session.payment_intent || session.id || "", Date.now(), orderId).run();
        }
      }
    }

    return new Response(JSON.stringify({ received: true }), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response("fail: " + err.message, { status: 500 });
  }
}
