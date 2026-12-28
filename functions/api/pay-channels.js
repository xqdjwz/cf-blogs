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
        'epay_enabled', 'epay_api_url', 'epay_pid', 'epay_key', 'epay_alipay_enabled', 'epay_wxpay_enabled',
        'pay_name_alipay', 'pay_name_epay_alipay', 'pay_name_epay_wxpay', 'pay_name_hashpay', 'pay_name_stripe',
        'hashpay_enabled', 'hashpay_api_url', 'hashpay_merchant_id', 'hashpay_api_key',
        'stripe_enabled', 'stripe_secret_key'
      )
    `).all();

    const cfg = {};
    rows.results.forEach(r => { cfg[r.key] = r.value; });

    const channels = [];

    if (cfg.alipay_enabled === "1" && cfg.alipay_app_id && cfg.alipay_private_key && cfg.alipay_public_key) {
      channels.push({ id: "alipay", label: cfg.pay_name_alipay || "支付宝扫码支付" });
    }
    if (cfg.epay_enabled === "1" && cfg.epay_api_url && cfg.epay_pid && cfg.epay_key) {
      const payTypes = [];
      if (cfg.epay_alipay_enabled !== "0") payTypes.push("alipay");
      if (cfg.epay_wxpay_enabled !== "0") payTypes.push("wxpay");
      if (payTypes.length > 0) {
        channels.push({
          id: "epay",
          label: "易支付",
          payTypes,
          labels: {
            alipay: cfg.pay_name_epay_alipay || "支付宝支付（易支付）",
            wxpay: cfg.pay_name_epay_wxpay || "微信支付（易支付）",
          },
        });
      }
    }
    if (cfg.hashpay_enabled === "1" && cfg.hashpay_api_url && cfg.hashpay_merchant_id && cfg.hashpay_api_key) {
      channels.push({ id: "hashpay", label: cfg.pay_name_hashpay || "加密货币支付" });
    }
    if (cfg.stripe_enabled === "1" && cfg.stripe_secret_key) {
      channels.push({ id: "stripe", label: cfg.pay_name_stripe || "Stripe 国际卡支付" });
    }

    return new Response(JSON.stringify(channels), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
