// 易支付 / 码支付类第三方接口适配器（经典 V1 页面跳转方式，MD5 签名）
// 签名算法：MD5( 按 key 升序排列的参数拼接成 key1=value1&key2=value2...，再拼接商户密钥 key )
// 下单：构造跳转链接 {epay_api_url}/submit.php?...，由前端在新窗口打开完成支付（与多数易支付/码支付系统兼容）
// 回调：GET 或 POST 到 notify_url，校验签名与交易状态后标记订单已支付
//
// 说明：Cloudflare Workers / Pages Functions 的 Web Crypto（crypto.subtle）不支持 MD5 算法，
// 因此这里内置了一份纯 JS 实现的 MD5（公有领域算法，非第三方网络请求），用于兼容易支付类接口的签名要求。

// ---------------- 纯 JS MD5 实现（公有领域算法） ----------------
function md5cycle(x, k) {
  let a = x[0], b = x[1], c = x[2], d = x[3];
  a = ff(a, b, c, d, k[0], 7, -680876936); d = ff(d, a, b, c, k[1], 12, -389564586);
  c = ff(c, d, a, b, k[2], 17, 606105819); b = ff(b, c, d, a, k[3], 22, -1044525330);
  a = ff(a, b, c, d, k[4], 7, -176418897); d = ff(d, a, b, c, k[5], 12, 1200080426);
  c = ff(c, d, a, b, k[6], 17, -1473231341); b = ff(b, c, d, a, k[7], 22, -45705983);
  a = ff(a, b, c, d, k[8], 7, 1770035416); d = ff(d, a, b, c, k[9], 12, -1958414417);
  c = ff(c, d, a, b, k[10], 17, -42063); b = ff(b, c, d, a, k[11], 22, -1990404162);
  a = ff(a, b, c, d, k[12], 7, 1804603682); d = ff(d, a, b, c, k[13], 12, -40341101);
  c = ff(c, d, a, b, k[14], 17, -1502002290); b = ff(b, c, d, a, k[15], 22, 1236535329);

  a = gg(a, b, c, d, k[1], 5, -165796510); d = gg(d, a, b, c, k[6], 9, -1069501632);
  c = gg(c, d, a, b, k[11], 14, 643717713); b = gg(b, c, d, a, k[0], 20, -373897302);
  a = gg(a, b, c, d, k[5], 5, -701558691); d = gg(d, a, b, c, k[10], 9, 38016083);
  c = gg(c, d, a, b, k[15], 14, -660478335); b = gg(b, c, d, a, k[4], 20, -405537848);
  a = gg(a, b, c, d, k[9], 5, 568446438); d = gg(d, a, b, c, k[14], 9, -1019803690);
  c = gg(c, d, a, b, k[3], 14, -187363961); b = gg(b, c, d, a, k[8], 20, 1163531501);
  a = gg(a, b, c, d, k[13], 5, -1444681467); d = gg(d, a, b, c, k[2], 9, -51403784);
  c = gg(c, d, a, b, k[7], 14, 1735328473); b = gg(b, c, d, a, k[12], 20, -1926607734);

  a = hh(a, b, c, d, k[5], 4, -378558); d = hh(d, a, b, c, k[8], 11, -2022574463);
  c = hh(c, d, a, b, k[11], 16, 1839030562); b = hh(b, c, d, a, k[14], 23, -35309556);
  a = hh(a, b, c, d, k[1], 4, -1530992060); d = hh(d, a, b, c, k[4], 11, 1272893353);
  c = hh(c, d, a, b, k[7], 16, -155497632); b = hh(b, c, d, a, k[10], 23, -1094730640);
  a = hh(a, b, c, d, k[13], 4, 681279174); d = hh(d, a, b, c, k[0], 11, -358537222);
  c = hh(c, d, a, b, k[3], 16, -722521979); b = hh(b, c, d, a, k[6], 23, 76029189);
  a = hh(a, b, c, d, k[9], 4, -640364487); d = hh(d, a, b, c, k[12], 11, -421815835);
  c = hh(c, d, a, b, k[15], 16, 530742520); b = hh(b, c, d, a, k[2], 23, -995338651);

  a = ii(a, b, c, d, k[0], 6, -198630844); d = ii(d, a, b, c, k[7], 10, 1126891415);
  c = ii(c, d, a, b, k[14], 15, -1416354905); b = ii(b, c, d, a, k[5], 21, -57434055);
  a = ii(a, b, c, d, k[12], 6, 1700485571); d = ii(d, a, b, c, k[3], 10, -1894986606);
  c = ii(c, d, a, b, k[10], 15, -1051523); b = ii(b, c, d, a, k[1], 21, -2054922799);
  a = ii(a, b, c, d, k[8], 6, 1873313359); d = ii(d, a, b, c, k[15], 10, -30611744);
  c = ii(c, d, a, b, k[6], 15, -1560198380); b = ii(b, c, d, a, k[13], 21, 1309151649);
  a = ii(a, b, c, d, k[4], 6, -145523070); d = ii(d, a, b, c, k[11], 10, -1120210379);
  c = ii(c, d, a, b, k[2], 15, 718787259); b = ii(b, c, d, a, k[9], 21, -343485551);

  x[0] = add32(a, x[0]); x[1] = add32(b, x[1]); x[2] = add32(c, x[2]); x[3] = add32(d, x[3]);
}
function cmn(q, a, b, x, s, t) {
  a = add32(add32(a, q), add32(x, t));
  return add32((a << s) | (a >>> (32 - s)), b);
}
function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }

function md51(s) {
  const n = s.length;
  const state = [1732584193, -271733879, -1732584194, 271733878];
  let i;
  for (i = 64; i <= s.length; i += 64) { md5cycle(state, md5blk(s.substring(i - 64, i))); }
  s = s.substring(i - 64);
  const tail = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (i = 0; i < s.length; i++) tail[i >> 2] |= s.charCodeAt(i) << ((i % 4) << 3);
  tail[i >> 2] |= 0x80 << ((i % 4) << 3);
  if (i > 55) { md5cycle(state, tail); for (i = 0; i < 16; i++) tail[i] = 0; }
  tail[14] = n * 8;
  md5cycle(state, tail);
  return state;
}
function md5blk(s) {
  const blks = [];
  for (let i = 0; i < 64; i += 4) {
    blks[i >> 2] = s.charCodeAt(i) + (s.charCodeAt(i + 1) << 8) + (s.charCodeAt(i + 2) << 16) + (s.charCodeAt(i + 3) << 24);
  }
  return blks;
}
const HEX_CHR = '0123456789abcdef'.split('');
function rhex(n) {
  let s = '';
  for (let j = 0; j < 4; j++) s += HEX_CHR[(n >> (j * 8 + 4)) & 0x0F] + HEX_CHR[(n >> (j * 8)) & 0x0F];
  return s;
}
function hex(x) { for (let i = 0; i < x.length; i++) x[i] = rhex(x[i]); return x.join(''); }
function add32(a, b) { return (a + b) & 0xFFFFFFFF; }

function md5(str) {
  const utf8 = unescape(encodeURIComponent(str));
  return hex(md51(utf8));
}
// ---------------- MD5 实现结束 ----------------

const yuan = c => (c / 100).toFixed(2);

function signStr(p) {
  return Object.keys(p)
    .filter(k => k !== 'sign' && k !== 'sign_type' && p[k] !== undefined && p[k] !== null && p[k] !== '')
    .sort()
    .map(k => `${k}=${p[k]}`)
    .join('&');
}

// 构造易支付跳转链接，前端在新窗口打开即可完成支付
export function buildPayUrl(cfg, o) {
  const p = {
    pid: cfg.epay_pid,
    type: o.type || 'alipay',
    out_trade_no: o.id,
    notify_url: o.notifyUrl,
    return_url: o.returnUrl || o.notifyUrl,
    name: String(o.subject || '文章解锁').slice(0, 100),
    money: yuan(o.amount),
  };
  p.sign = md5(signStr(p) + cfg.epay_key);
  p.sign_type = 'MD5';
  const base = String(cfg.epay_api_url || '').replace(/\/$/, '');
  return `${base}/submit.php?${new URLSearchParams(p).toString()}`;
}

// 校验易支付异步通知签名，成功后返回订单号/交易号/金额（单位：分）
export async function verifyNotify(cfg, p) {
  if (!p || String(p.pid || '') !== String(cfg.epay_pid)) return null;
  if (p.trade_status && p.trade_status !== 'TRADE_SUCCESS') return null;
  const sign = String(p.sign || '').toLowerCase();
  const expected = md5(signStr(p) + cfg.epay_key);
  if (sign !== expected) return null;
  return { id: p.out_trade_no, tradeNo: p.trade_no || '', amount: Math.round(parseFloat(p.money || '0') * 100) };
}

export const ack = 'success';
