// 数据库 / R2 公共辅助：
// 1. getBucket(env)：兼容 R2 绑定变量名不是 MY_BUCKET 的情况（扫描 env 中任意具备 R2 能力的方法的对象），
//    返回 null 表示当前部署没有绑定 R2 存储桶（此时文章正文仍可保存到 D1 的 content_md 字段作为兜底）。
// 2. ensureSchema(env)：每次冷启动时自动补齐缺失的表和字段（posts 的 content_text / price_cents /
//    is_pinned / tags / content_md，以及 config / orders 表），这样即使忘记手动执行迁移脚本也能正常使用。

const POST_EXTRA_COLUMNS = [
  ["content_text", "TEXT DEFAULT ''"],
  ["price_cents", "INTEGER DEFAULT 0"],
  ["is_pinned", "INTEGER DEFAULT 0"],
  ["tags", "TEXT DEFAULT ''"],
  ["content_md", "TEXT DEFAULT ''"],
];

const ORDER_EXTRA_COLUMNS = [
  ["ip", "TEXT DEFAULT ''"],
  ["pay_type", "TEXT DEFAULT ''"],
];

let schemaPromise = null;

// 订单有效期：5 分钟未支付自动过期
export const PAY_EXPIRE_MS = 5 * 60 * 1000;

// 把超过 5 分钟仍未支付的 pending 订单标记为 expired
export async function expireStaleOrders(env) {
  if (!env || !env.DB) return;
  try {
    await env.DB.prepare(
      "UPDATE orders SET status='expired' WHERE status='pending' AND created_at < ?"
    ).bind(Date.now() - PAY_EXPIRE_MS).run();
  } catch (e) {}
}

// 同一 IP 下单限制：已有未过期待支付订单时禁止重复下单；10 分钟内最多 5 笔订单
export async function enforceOrderLimit(env, ip) {
  if (!ip || !env || !env.DB) return null;
  try {
    const pending = await env.DB.prepare(
      "SELECT id, created_at FROM orders WHERE ip = ? AND status = 'pending' AND created_at >= ? ORDER BY created_at DESC LIMIT 1"
    ).bind(ip, Date.now() - PAY_EXPIRE_MS).first();
    if (pending) {
      const left = Math.max(0, Math.ceil((Number(pending.created_at || 0) + PAY_EXPIRE_MS - Date.now()) / 1000));
      return `您有未完成的支付订单，请先完成支付，或等待订单过期（剩余约 ${left} 秒）后再下单`;
    }
    const row = await env.DB.prepare(
      "SELECT COUNT(*) as count FROM orders WHERE ip = ? AND created_at >= ?"
    ).bind(ip, Date.now() - 10 * 60 * 1000).first();
    if (row && Number(row.count) >= 5) {
      return "下单过于频繁，请稍后再试";
    }
  } catch (e) {}
  return null;
}

export function getClientIP(request) {
  if (!request) return "";
  const cf = request.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = request.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "";
}

export function getBucket(env) {
  if (!env) return null;
  const direct = env.MY_BUCKET;
  if (direct && typeof direct.put === "function" && typeof direct.get === "function") return direct;
  for (const key of Object.keys(env)) {
    const value = env[key];
    if (
      value &&
      typeof value.put === "function" &&
      typeof value.get === "function" &&
      typeof value.delete === "function"
    ) {
      return value;
    }
  }
  return null;
}

export async function ensureSchema(env) {
  if (!env || !env.DB) return;
  if (!schemaPromise) {
    schemaPromise = (async () => {
      try {
        await env.DB.prepare(`CREATE TABLE IF NOT EXISTS posts (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          summary TEXT,
          date TEXT NOT NULL,
          category TEXT DEFAULT '未分类',
          cover TEXT DEFAULT '',
          series TEXT DEFAULT '默认系列',
          layout_mode TEXT DEFAULT 'standard',
          status TEXT DEFAULT 'publish',
          weight INTEGER DEFAULT 0,
          views INTEGER DEFAULT 0,
          content_text TEXT DEFAULT '',
          price_cents INTEGER DEFAULT 0,
          is_pinned INTEGER DEFAULT 0,
          tags TEXT DEFAULT '',
          content_md TEXT DEFAULT ''
        )`).run();
        await env.DB.prepare(
          "CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
        ).run();
        await env.DB.prepare(`CREATE TABLE IF NOT EXISTS orders (
          id TEXT PRIMARY KEY,
          post_id TEXT NOT NULL,
          amount_cents INTEGER NOT NULL,
          channel TEXT NOT NULL DEFAULT 'alipay',
          status TEXT DEFAULT 'pending',
          trade_no TEXT DEFAULT '',
          access_token TEXT NOT NULL,
          created_at INTEGER,
          paid_at INTEGER,
          ip TEXT DEFAULT '',
          pay_type TEXT DEFAULT ''
        )`).run();
        await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_orders_post ON orders(post_id, status)").run();

        let existing = new Set();
        try {
          const info = await env.DB.prepare("PRAGMA table_info(posts)").all();
          existing = new Set((info.results || []).map(r => r.name));
        } catch (e) {}
        for (const [col, def] of POST_EXTRA_COLUMNS) {
          if (!existing.has(col)) {
            try {
              await env.DB.prepare(`ALTER TABLE posts ADD COLUMN ${col} ${def}`).run();
            } catch (e) {}
          }
        }

        let existingOrders = new Set();
        try {
          const info = await env.DB.prepare("PRAGMA table_info(orders)").all();
          existingOrders = new Set((info.results || []).map(r => r.name));
        } catch (e) {}
        for (const [col, def] of ORDER_EXTRA_COLUMNS) {
          if (!existingOrders.has(col)) {
            try {
              await env.DB.prepare(`ALTER TABLE orders ADD COLUMN ${col} ${def}`).run();
            } catch (e) {}
          }
        }
      } catch (e) {
        // 自动补齐结构失败时不影响接口本身正常返回（例如只读权限或 D1 暂时异常），下次请求会重试
        schemaPromise = null;
      }
    })();
  }
  return schemaPromise;
}
