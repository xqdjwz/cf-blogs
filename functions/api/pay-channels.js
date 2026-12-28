// 公开接口：返回已启用且配置完整的支付渠道列表（仅 id + label，绝不包含任何密钥字段）
// GET /api/pay-channels
// 前台付费墙据此动态渲染按钮，不再通过 /api/config 读取完整配置来判断渠道是否启用，
// 避免普通游客请求连带读到任何支付相关的敏感字段。
export async function onRequestGet(context) {
  const { env } = context;

  try {
    const rows = await env.DB.prepare(`
      SELECT key, value FROM config WHERE key IN (
        'alipay_enabled', 'alipay_app_id', 'alipay_private_key', 'alipay_public_key',
        'epay_enabled', 'epay_api_url', 'epay_pid', 'epay_key',
        'hashpay_enabled', 'hashpay_api_url', 'hashpay_merchant_id', 'hashpay_api_key',
        'stripe_enabled', 'stripe_secret_key'
      )
    `).all();

    const cfg = {};
    rows.results.forEach(r => { cfg[r.key] = r.value; });

    const channels = [];

    if (cfg.alipay_enabled === "1" && cfg.alipay_app_id && cfg.alipay_private_key && cfg.alipay_public_key) {
      channels.push({ id: "alipay", label: "支付宝扫码支付" });
    }
    if (cfg.epay_enabled === "1" && cfg.epay_api_url && cfg.epay_pid && cfg.epay_key) {
      channels.push({ id: "epay", label: "易支付（支付宝 / 微信）", payTypes: ["alipay", "wxpay"] });
    }
    if (cfg.hashpay_enabled === "1" && cfg.hashpay_api_url && cfg.hashpay_merchant_id && cfg.hashpay_api_key) {
      channels.push({ id: "hashpay", label: "加密货币支付" });
    }
    if (cfg.stripe_enabled === "1" && cfg.stripe_secret_key) {
      channels.push({ id: "stripe", label: "Stripe 国际卡支付" });
    }

    return new Response(JSON.stringify(channels), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
