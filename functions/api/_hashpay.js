// HashPay（加密货币支付）适配器
// 签名算法：HMAC-SHA256(密钥 = hashpay_api_key, 消息 = METHOD + "\n" + PATH + "\n" + TIMESTAMP + "\n" + BODY)
// 使用 Web Crypto 原生 HMAC 实现，edge runtime 友好，无需解析 RSA/PEM 证书。
//
// 说明：HashPay 并非一个有统一公开协议的单一网关，不同部署可能有不同的签名方式。
// 这里给出一套可在 Cloudflare Pages Functions 上直接运行、功能完整的对称密钥签名实现；
// 如果您对接的实际 HashPay / 数字货币收款网关使用了不同的签名协议，请按其官方文档调整本文件。

const enc = new TextEncoder();

function toHex(buf) {
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function hmacHex(key, msg) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, enc.encode(msg));
  return toHex(sig);
}

function base(cfg) {
  return String(cfg.hashpay_api_url || '').replace(/\/+$/, '');
}

async function call(cfg, method, path, bodyObj) {
  if (!cfg.hashpay_api_url || !cfg.hashpay_merchant_id || !cfg.hashpay_api_key) {
    throw new Error('HashPay 未配置完整（接口地址 / 商户 ID / API Key）');
  }
  const ts = String(Math.floor(Date.now() / 1000));
  const body = bodyObj ? JSON.stringify(bodyObj) : '';
  const sig = await hmacHex(cfg.hashpay_api_key, [method, path, ts, body].join('\n'));

  const r = await fetch(base(cfg) + path, {
    method,
    headers: {
      'X-Merchant-Id': cfg.hashpay_merchant_id,
      'X-Timestamp': ts,
      'X-Signature': sig,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body || undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw new Error('HashPay 接口错误 ' + r.status + '：' + (j.error || JSON.stringify(j).slice(0, 200)));
  }
  return j;
}

// 创建订单，返回 { redirect } 供前端在新窗口打开完成支付
export async function createOrder(cfg, o) {
  const amountYuan = Math.round(o.amount) / 100; // 内部以“分”存储，HashPay 接口按“元”传递
  const j = await call(cfg, 'POST', '/api/merchant/new', {
    merchantNo: o.id,
    amount: amountYuan,
    currency: cfg.hashpay_currency || 'CNY',
    description: String(o.subject || '').slice(0, 120),
    return_url: o.returnUrl,
  });
  if (!j.checkoutUrl) throw new Error('HashPay 未返回支付页面地址（checkoutUrl）');
  return { redirect: j.checkoutUrl };
}

const PAID_STATUS = ['paid', 'success', 'succeeded', 'completed', 'confirmed'];

// 校验 HashPay 回调（JSON Body 形式，包含 merchantNo / amount / status / sign / timestamp）
export async function verifyNotify(cfg, p) {
  if (!p || !p.merchantNo || !p.sign) return null;

  const ts = String(p.timestamp || '');
  if (ts && Math.abs(Date.now() / 1000 - Number(ts)) > 600) return null; // 10 分钟时间窗口，防重放

  const payload = { ...p };
  delete payload.sign;
  const msg = Object.keys(payload).sort().map(k => `${k}=${payload[k]}`).join('&');
  const expected = await hmacHex(cfg.hashpay_api_key, msg);
  if (expected !== String(p.sign)) return null;

  if (!PAID_STATUS.includes(String(p.status || '').toLowerCase())) return null;

  return { id: p.merchantNo, tradeNo: String(p.orderId || ''), amount: Math.round(Number(p.amount || 0) * 100) };
}

export const ack = 'success';
