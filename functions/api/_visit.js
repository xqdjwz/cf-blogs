// 访问统计公共函数：解析 UA / 来源，把访问记录按聚合维度写入 D1 visit_stats 表。
// 记录动作放在 waitUntil 中异步执行，不阻塞页面响应；不会增加浏览器额外请求。
import { ensureSchema } from "./_db.js";

const COUNTRY_NAMES = {
  CN: "中国", HK: "中国香港", TW: "中国台湾", MO: "中国澳门",
  US: "美国", JP: "日本", KR: "韩国", SG: "新加坡", MY: "马来西亚", TH: "泰国", VN: "越南", PH: "菲律宾", ID: "印度尼西亚", IN: "印度",
  GB: "英国", DE: "德国", FR: "法国", NL: "荷兰", IT: "意大利", ES: "西班牙", RU: "俄罗斯", CA: "加拿大", AU: "澳大利亚", NZ: "新西兰",
  BR: "巴西", MX: "墨西哥", TR: "土耳其", SA: "沙特阿拉伯", AE: "阿联酋", IL: "以色列", SE: "瑞典", CH: "瑞士", PL: "波兰", UA: "乌克兰",
  IE: "爱尔兰", BE: "比利时", AT: "奥地利", PT: "葡萄牙", CZ: "捷克", RO: "罗马尼亚", GR: "希腊", FI: "芬兰", DK: "丹麦", NO: "挪威",
};

export function countryLabel(code) {
  const c = String(code || "").toUpperCase();
  if (!c) return "未知";
  return COUNTRY_NAMES[c] || c;
}

function dayKey(ms) {
  return new Date(Number(ms) + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export function parseUA(uaRaw) {
  const ua = String(uaRaw || "");
  let device = "电脑";
  if (/ipad|tablet/i.test(ua)) device = "平板";
  else if (/mobile|iphone|ipod|android.*mobile|windows phone/i.test(ua)) device = "手机";

  let os = "其他";
  if (/windows nt/i.test(ua)) os = "Windows";
  else if (/iphone|ipad|ipod/i.test(ua)) os = "iOS";
  else if (/mac os x|macintosh/i.test(ua)) os = "macOS";
  else if (/android/i.test(ua)) os = "Android";
  else if (/cros/i.test(ua)) os = "ChromeOS";
  else if (/linux/i.test(ua)) os = "Linux";

  let browser = "其他";
  if (/micromessenger/i.test(ua)) browser = "微信";
  else if (/\bqq\//i.test(ua)) browser = "QQ";
  else if (/edg\//i.test(ua) || /edge\//i.test(ua)) browser = "Edge";
  else if (/opr\/|opera/i.test(ua)) browser = "Opera";
  else if (/firefox\//i.test(ua)) browser = "Firefox";
  else if (/chrome\//i.test(ua) || /crios\//i.test(ua)) browser = "Chrome";
  else if (/safari\//i.test(ua)) browser = "Safari";

  return { device, os, browser };
}

export function referrerLabel(referrerRaw, selfHost) {
  const ref = String(referrerRaw || "").trim();
  if (!ref) return "直接访问";
  try {
    const host = new URL(ref).host.toLowerCase();
    if (!host) return "直接访问";
    if (selfHost && host === String(selfHost).toLowerCase()) return "站内跳转";
    if (/(google|bing|baidu|sogou|so\.com|duckduckgo|yandex|sm\.cn)/i.test(host)) return "搜索引擎";
    if (/(weixin|wechat|qq\.com)/i.test(host)) return "微信 / QQ";
    if (/(weibo|zhihu|douyin|toutiao|bilibili|xiaohongshu|facebook|twitter|x\.com|t\.co|instagram|tiktok)/i.test(host)) return "社交媒体";
    return host.slice(0, 80);
  } catch (e) {
    return "直接访问";
  }
}

export async function recordVisit(env, request, path) {
  try {
    if (!env || !env.DB || !request) return;
    const ua = request.headers.get("user-agent") || "";
    if (!ua || /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|headless|monitor|uptime/i.test(ua)) return;

    const cf = request.cf || {};
    const country = String(cf.country || "").toUpperCase().slice(0, 8);
    const region = String(cf.region || "").slice(0, 60);
    const city = String(cf.city || "").slice(0, 60);
    let selfHost = "";
    try { selfHost = new URL(request.url).host; } catch (e) {}
    const referrer = referrerLabel(request.headers.get("referer") || "", selfHost);
    const { device, os, browser } = parseUA(ua);
    const day = dayKey(Date.now());
    const safePath = String(path || "/").slice(0, 200);

    await ensureSchema(env);
    await env.DB.prepare(
      "INSERT INTO visit_stats (day, path, country, region, city, referrer, device, os, browser, count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT(day, path, country, region, city, referrer, device, os, browser) DO UPDATE SET count = count + 1"
    ).bind(day, safePath, country, region, city, referrer, device, os, browser).run();
  } catch (e) {}
}
