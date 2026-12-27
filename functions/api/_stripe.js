// Stripe 适配器 —— 使用 fetch 直接调用 Stripe REST API（Checkout Session 模式）
// 不依赖 stripe-node SDK（Cloudflare Pages Functions 是 edge runtime，node_modules 原生 SDK 不一定可用）
// Webhook 验签使用 Stripe 官方文档描述的 HMAC-SHA256 算法，纯 Web Crypto 实现。

const enc = new TextEncoder();

function toHex(buf) {
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSha256Hex(key, msg) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(msg));
  return toHex(sig);
}

// 创建 Checkout Session，返回 { redirect, sessionId }
export async function createCheckoutSession(cfg, o) {
  if (!cfg.stripe_secret_key) throw new Error('Stripe 未配置 Secret Key');

  const body = {
    mode: 'payment',
    success_url: o.successUrl,
    cancel_url: o.cancelUrl,
    client_reference_id: o.id,
    'metadata[order_id]': o.id,
    'line_items[0][quantity]': 1,
    'line_items[0][price_data][currency]': o.currency || 'cny',
    'line_items[0][price_data][unit_amount]': o.amount,
    'line_items[0][price_data][product_data][name]': String(o.subject || '文章解锁').slice(0, 100),
  };

  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${cfg.stripe_secret_key}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: Object.entries(body).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&'),
  });

  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw new Error('Stripe 创建会话失败：' + (j.error && j.error.message ? j.error.message : JSON.stringify(j).slice(0, 200)));
  }
  return { redirect: j.url, sessionId: j.id };
}

// 校验 Stripe-Signature 请求头，格式形如 "t=1614556800,v1=abcdef..."
export async function verifyWebhookSignature(payloadRaw, sigHeader, secret, toleranceSec = 300) {
  if (!sigHeader) return false;
  const parts = {};
  sigHeader.split(',').forEach(kv => {
    const idx = kv.indexOf('=');
    if (idx === -1) return;
    parts[kv.slice(0, idx)] = kv.slice(idx + 1);
  });
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > toleranceSec) return false;

  const expected = await hmacSha256Hex(secret, `${t}.${payloadRaw}`);
  return expected === v1;
}

export async function queryCheckoutSession(cfg, sessionId) {
  const r = await fetch(`https://api.stripe.com/v1/checkout/sessions/${sessionId}`, {
    headers: { 'Authorization': `Bearer ${cfg.stripe_secret_key}` },
  });
  if (!r.ok) return null;
  return r.json();
}
