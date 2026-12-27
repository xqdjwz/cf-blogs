// 支付宝 RSA2 签名与当面付（扫码支付）适配器
// 参考自用户 XQBLOG 付费版同款实现，仅保留 alipay.trade.precreate（当面付二维码）与异步通知验签

const enc = new TextEncoder();

function der(s) {
  return Uint8Array.from(atob(String(s || '').replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
}

const ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

function bjTime() {
  return new Date(Date.now() + 8 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);
}

const b64 = buf => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };

// 支付宝签名字符串拼接：按 key 排序，排除 sign / sign_type / byte_array 等字段
function signStr(params, exclude = ['sign']) {
  return Object.keys(params)
    .filter(k => !exclude.includes(k) && params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map(k => `${k}=${params[k]}`)
    .join('&');
}

const yuan = cents => (cents / 100).toFixed(2);

export const ack = 'success';

// 创建当面付订单，返回二维码内容（qr_code）供前端生成二维码图案
export async function createQrOrder(cfg, o) {
  const p = {
    app_id: cfg.alipay_app_id,
    method: 'alipay.trade.precreate',
    format: 'JSON',
    charset: 'utf-8',
    sign_type: 'RSA2',
    timestamp: bjTime(),
    version: '1.0',
    notify_url: o.notifyUrl,
    biz_content: JSON.stringify({
      out_trade_no: o.id,
      total_amount: yuan(o.amount),
      subject: (o.subject || '').slice(0, 128),
      product_code: 'QR_CODE_OFFLINE',
    }),
  };

  const key = await crypto.subtle.importKey('pkcs8', der(cfg.alipay_private_key), ALG, false, ['sign']);
  p.sign = b64(await crypto.subtle.sign(ALG, key, enc.encode(signStr(p, ['sign']))));

  const gateway = (cfg.alipay_gateway || 'https://openapi.alipay.com/gateway.do').replace(/\/$/, '');
  const url = `${gateway}?${new URLSearchParams(p)}`;

  const r = await fetch(url);
  const text = await r.text();
  let respData;
  try {
    const j = JSON.parse(text);
    respData = j.alipay_trade_precreate_response;
  } catch {
    throw new Error('支付宝当面付响应解析失败');
  }
  if (!respData || respData.code !== '10000') {
    throw new Error('支付宝当面付下单失败: ' + (respData?.sub_msg || respData?.msg || '未知错误'));
  }
  return { qrCode: respData.qr_code, orderId: o.id };
}

// 校验支付宝异步通知（notify_url）的签名，并确认交易成功
export async function verifyNotify(cfg, p) {
  if (!['TRADE_SUCCESS', 'TRADE_FINISHED'].includes(p.trade_status) || p.app_id !== cfg.alipay_app_id) return null;
  const key = await crypto.subtle.importKey('spki', der(cfg.alipay_public_key), ALG, false, ['verify']);
  const sign = Uint8Array.from(atob(p.sign || ''), c => c.charCodeAt(0));
  const ok = await crypto.subtle.verify(ALG, key, sign, enc.encode(signStr(p)));
  return ok ? { id: p.out_trade_no, tradeNo: p.trade_no, amount: Math.round(parseFloat(p.total_amount || '0') * 100) } : null;
}

// 主动查询订单状态（供前端轮询兜底使用，不完全依赖异步通知）
export async function queryOrder(cfg, orderId) {
  const gateway = (cfg.alipay_gateway || 'https://openapi.alipay.com/gateway.do').replace(/\/$/, '');
  const p = {
    app_id: cfg.alipay_app_id,
    method: 'alipay.trade.query',
    format: 'JSON',
    charset: 'utf-8',
    sign_type: 'RSA2',
    timestamp: bjTime(),
    version: '1.0',
    biz_content: JSON.stringify({ out_trade_no: orderId }),
  };
  const key = await crypto.subtle.importKey('pkcs8', der(cfg.alipay_private_key), ALG, false, ['sign']);
  p.sign = b64(await crypto.subtle.sign(ALG, key, enc.encode(signStr(p, ['sign']))));
  const r = await fetch(`${gateway}?${new URLSearchParams(p)}`);
  const j = await r.json().catch(() => ({}));
  const resp = j.alipay_trade_query_response;
  if (!resp || resp.code !== '10000') return null;
  return { status: resp.trade_status, tradeNo: resp.trade_no };
}
