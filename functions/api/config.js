import { verifyPassword } from "./_auth.js";
import { ensureSchema } from "./_db.js";

// 支付渠道密钥/开关以及水印、压缩参数均视为"后台内部配置"，仅管理员鉴权请求可见；
// 公开 GET 请求不会返回任何渠道密钥字段。前台判断某渠道是否可用，请改用 /api/pay-channels
// （该接口只返回已启用且配置完整的渠道 id + label，不会连带暴露密钥）。
const ADMIN_ONLY_KEYS = [
  'alipay_app_id', 'alipay_private_key', 'alipay_public_key', 'alipay_gateway', 'alipay_enabled',
  'epay_enabled', 'epay_api_url', 'epay_pid', 'epay_key', 'epay_alipay_enabled', 'epay_wxpay_enabled',
  'pay_name_alipay', 'pay_name_epay_alipay', 'pay_name_epay_wxpay', 'pay_name_hashpay', 'pay_name_stripe',
  'hashpay_enabled', 'hashpay_api_url', 'hashpay_merchant_id', 'hashpay_api_key', 'hashpay_currency',
  'stripe_enabled', 'stripe_secret_key', 'stripe_webhook_secret',
  'watermark_enabled', 'watermark_text', 'watermark_position', 'watermark_font_size', 'watermark_opacity', 'watermark_min_width',
  'compress_quality', 'compress_max_width'
];

const PUBLIC_KEYS = [
  'site_title', 'site_subtitle', 'site_categories',
  'site_series', 'site_nav_links', 'site_layout_mode',
  'site_popular_limit', 'site_r2_domain', 'site_copyright', 'site_icon',
  'site_notice_enabled', 'site_notice_title', 'site_notice_content', 'site_notice_link',
  'site_carousel_enabled', 'site_carousel_items',
  'site_post_ad_enabled', 'site_post_ad_image', 'site_post_ad_link',
  'site_ad1_enabled', 'site_ad1_image', 'site_ad1_link',
  'site_ad2_enabled', 'site_ad2_image', 'site_ad2_link'
];

const ALL_CONFIG_KEYS = [...PUBLIC_KEYS, ...ADMIN_ONLY_KEYS];

// 支付密钥等敏感字段：管理员 GET 时只返回掩码，POST 时留空/掩码表示保持原值不变
const SENSITIVE_KEYS = [
  'alipay_private_key', 'alipay_public_key', 'epay_key',
  'hashpay_api_key', 'stripe_secret_key', 'stripe_webhook_secret'
];
const SECRET_MASK = '********';

export async function onRequest(context) {
  const { request, env } = context;

  // 1. GET 请求：公开获取站点配置（公开字段），管理员鉴权后额外返回内部/敏感字段
  if (request.method === "GET") {
    try {
      await ensureSchema(env);
      const authHeader = request.headers.get("Authorization");
      const isAdmin = await verifyPassword(authHeader, env);

      const placeholders = ALL_CONFIG_KEYS.map(() => '?').join(',');
      const rows = await env.DB.prepare(
        `SELECT key, value FROM config WHERE key IN (${placeholders})`
      ).bind(...ALL_CONFIG_KEYS).all();

      const configMap = {};
      rows.results.forEach(row => {
        // 支付渠道密钥/水印/压缩等内部配置，仅管理员后台请求可见
        if (!isAdmin && ADMIN_ONLY_KEYS.includes(row.key)) {
          return;
        }
        if (isAdmin && SENSITIVE_KEYS.includes(row.key)) {
          configMap[row.key] = row.value ? SECRET_MASK : '';
          return;
        }
        configMap[row.key] = row.value;
      });

      // 如果 D1 数据库中未配置该字段，可以尝试读取 env 中的环境变量作为备选
      if (!configMap['site_r2_domain'] && env.R2_PUBLIC_DOMAIN) {
        configMap['site_r2_domain'] = env.R2_PUBLIC_DOMAIN;
      }

      return new Response(JSON.stringify(configMap), { headers: { "Content-Type": "application/json" } });
    } catch (err) {
      return new Response(err.message, { status: 500 });
    }
  }

  // 2. POST 请求：更新站点配置（含支付渠道/水印/压缩/页脚版权等所有字段）
  if (request.method === "POST") {
    const authHeader = request.headers.get("Authorization");
    if (!(await verifyPassword(authHeader, env))) {
      return new Response("Unauthorized", { status: 401 });
    }

    try {
      await ensureSchema(env);
      const body = await request.json();

      // 快速设置分类（后台「添加分类」用）：只更新 site_categories，不改动其他配置
      if (body && body.action === 'set_categories') {
        const rawList = Array.isArray(body.site_categories) ? body.site_categories : [];
        const list = [...new Set(rawList.map(x => String(x == null ? '' : x).trim()).filter(Boolean))];
        if (list.length === 0) {
          return new Response(JSON.stringify({ error: '分类列表不能为空' }), { status: 400, headers: { "Content-Type": "application/json" } });
        }
        await env.DB.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)").bind("site_categories", JSON.stringify(list)).run();
        return new Response(JSON.stringify({ success: true, site_categories: list }), { headers: { "Content-Type": "application/json" } });
      }

      const {
        site_title, site_subtitle, site_categories, site_series, site_nav_links,
        site_layout_mode, site_popular_limit, site_r2_domain, site_copyright, site_icon,
        site_notice_enabled, site_notice_title, site_notice_content, site_notice_link,
        site_carousel_enabled, site_carousel_items,
        site_post_ad_enabled, site_post_ad_image, site_post_ad_link,
        site_ad1_enabled, site_ad1_image, site_ad1_link,
        site_ad2_enabled, site_ad2_image, site_ad2_link,

        alipay_enabled, alipay_app_id, alipay_private_key, alipay_public_key, alipay_gateway,

        epay_enabled, epay_api_url, epay_pid, epay_key, epay_alipay_enabled, epay_wxpay_enabled,
        pay_name_alipay, pay_name_epay_alipay, pay_name_epay_wxpay, pay_name_hashpay, pay_name_stripe,

        hashpay_enabled, hashpay_api_url, hashpay_merchant_id, hashpay_api_key, hashpay_currency,

        stripe_enabled, stripe_secret_key, stripe_webhook_secret,

        watermark_enabled, watermark_text, watermark_position, watermark_font_size, watermark_opacity, watermark_min_width,

        compress_quality, compress_max_width
      } = body;

      // 读取已保存的敏感字段，传入空值或掩码时保持原值不变（前端不再回显明文密钥）
      const existingSecrets = {};
      try {
        const placeholders = SENSITIVE_KEYS.map(() => '?').join(',');
        const rows = await env.DB.prepare(`SELECT key, value FROM config WHERE key IN (${placeholders})`).bind(...SENSITIVE_KEYS).all();
        (rows.results || []).forEach(r => { existingSecrets[r.key] = r.value || ''; });
      } catch (e) {}
      const keepSecret = (key, incoming) => {
        const v = incoming === undefined || incoming === null ? '' : String(incoming).trim();
        if (!v || v === SECRET_MASK) return existingSecrets[key] || '';
        return v;
      };

      const stmt = env.DB.prepare("INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)");
      await env.DB.batch([
        stmt.bind("site_title", site_title),
        stmt.bind("site_subtitle", site_subtitle),
        stmt.bind("site_categories", JSON.stringify(site_categories)),
        stmt.bind("site_series", JSON.stringify(site_series)),
        stmt.bind("site_nav_links", JSON.stringify(site_nav_links)),
        stmt.bind("site_layout_mode", site_layout_mode),
        stmt.bind("site_popular_limit", String(site_popular_limit)),
        stmt.bind("site_r2_domain", site_r2_domain ? String(site_r2_domain).trim() : ""),
        stmt.bind("site_icon", site_icon ? String(site_icon).trim() : ""),
        stmt.bind("site_copyright", site_copyright ? String(site_copyright).trim() : "\u00a9 2026 blogs.xqdj.qzz.io"),
        stmt.bind("site_notice_enabled", site_notice_enabled ? "1" : "0"),
        stmt.bind("site_notice_title", site_notice_title ? String(site_notice_title).trim().slice(0, 100) : "站点通知"),
        stmt.bind("site_notice_content", site_notice_content ? String(site_notice_content).trim().slice(0, 2000) : ""),
        stmt.bind("site_notice_link", site_notice_link ? String(site_notice_link).trim() : ""),
        stmt.bind("site_carousel_enabled", site_carousel_enabled ? "1" : "0"),
        stmt.bind("site_carousel_items", JSON.stringify(Array.isArray(site_carousel_items) ? site_carousel_items.slice(0, 10) : [])),
        stmt.bind("site_post_ad_enabled", site_post_ad_enabled ? "1" : "0"),
        stmt.bind("site_post_ad_image", site_post_ad_image ? String(site_post_ad_image).trim() : ""),
        stmt.bind("site_post_ad_link", site_post_ad_link ? String(site_post_ad_link).trim() : ""),
        stmt.bind("site_ad1_enabled", site_ad1_enabled === undefined ? "0" : (site_ad1_enabled ? "1" : "0")),
        stmt.bind("site_ad1_image", site_ad1_image ? String(site_ad1_image).trim() : ""),
        stmt.bind("site_ad1_link", site_ad1_link ? String(site_ad1_link).trim() : ""),
        stmt.bind("site_ad2_enabled", site_ad2_enabled === undefined ? "0" : (site_ad2_enabled ? "1" : "0")),
        stmt.bind("site_ad2_image", site_ad2_image ? String(site_ad2_image).trim() : ""),
        stmt.bind("site_ad2_link", site_ad2_link ? String(site_ad2_link).trim() : ""),

        stmt.bind("alipay_enabled", alipay_enabled ? "1" : "0"),
        stmt.bind("alipay_app_id", alipay_app_id ? String(alipay_app_id).trim() : ""),
        stmt.bind("alipay_private_key", keepSecret("alipay_private_key", alipay_private_key)),
        stmt.bind("alipay_public_key", keepSecret("alipay_public_key", alipay_public_key)),
        stmt.bind("alipay_gateway", alipay_gateway ? String(alipay_gateway).trim() : "https://openapi.alipay.com/gateway.do"),

        stmt.bind("epay_enabled", epay_enabled ? "1" : "0"),
        stmt.bind("epay_api_url", epay_api_url ? String(epay_api_url).trim() : ""),
        stmt.bind("epay_pid", epay_pid ? String(epay_pid).trim() : ""),
        stmt.bind("epay_key", keepSecret("epay_key", epay_key)),
        stmt.bind("epay_alipay_enabled", epay_alipay_enabled === undefined ? "1" : (epay_alipay_enabled ? "1" : "0")),
        stmt.bind("epay_wxpay_enabled", epay_wxpay_enabled === undefined ? "1" : (epay_wxpay_enabled ? "1" : "0")),
        stmt.bind("pay_name_alipay", pay_name_alipay && String(pay_name_alipay).trim() ? String(pay_name_alipay).trim() : "支付宝扫码支付"),
        stmt.bind("pay_name_epay_alipay", pay_name_epay_alipay && String(pay_name_epay_alipay).trim() ? String(pay_name_epay_alipay).trim() : "支付宝支付（易支付）"),
        stmt.bind("pay_name_epay_wxpay", pay_name_epay_wxpay && String(pay_name_epay_wxpay).trim() ? String(pay_name_epay_wxpay).trim() : "微信支付（易支付）"),
        stmt.bind("pay_name_hashpay", pay_name_hashpay && String(pay_name_hashpay).trim() ? String(pay_name_hashpay).trim() : "加密货币支付"),
        stmt.bind("pay_name_stripe", pay_name_stripe && String(pay_name_stripe).trim() ? String(pay_name_stripe).trim() : "Stripe 国际卡支付"),

        stmt.bind("hashpay_enabled", hashpay_enabled ? "1" : "0"),
        stmt.bind("hashpay_api_url", hashpay_api_url ? String(hashpay_api_url).trim() : ""),
        stmt.bind("hashpay_merchant_id", hashpay_merchant_id ? String(hashpay_merchant_id).trim() : ""),
        stmt.bind("hashpay_api_key", keepSecret("hashpay_api_key", hashpay_api_key)),
        stmt.bind("hashpay_currency", hashpay_currency ? String(hashpay_currency).trim() : "CNY"),

        stmt.bind("stripe_enabled", stripe_enabled ? "1" : "0"),
        stmt.bind("stripe_secret_key", keepSecret("stripe_secret_key", stripe_secret_key)),
        stmt.bind("stripe_webhook_secret", keepSecret("stripe_webhook_secret", stripe_webhook_secret)),

        stmt.bind("watermark_enabled", watermark_enabled ? "1" : "0"),
        stmt.bind("watermark_text", watermark_text ? String(watermark_text).trim() : ""),
        stmt.bind("watermark_position", watermark_position ? String(watermark_position).trim() : "br"),
        stmt.bind("watermark_font_size", String(watermark_font_size || 24)),
        stmt.bind("watermark_opacity", String(watermark_opacity !== undefined && watermark_opacity !== "" ? watermark_opacity : 0.5)),
        stmt.bind("watermark_min_width", String(Math.max(0, parseInt(watermark_min_width, 10) || 0))),

        stmt.bind("compress_quality", String(compress_quality || 80)),
        stmt.bind("compress_max_width", String(compress_max_width || 1600)),
      ]);

      return new Response(JSON.stringify({ success: true }), { headers: { "Content-Type": "application/json" } });
    } catch (err) {
      return new Response(err.message, { status: 500 });
    }
  }

  return new Response("Method not allowed", { status: 405 });
}
