// 后台仪表盘统计：GET /api/stats  （管理员鉴权）
// 返回文章数量（总数/已发布/草稿）、总阅读量、订单数量（按状态）、总收入、近 7 天收入/订单、
// 分类/系列文章数分布、阅读量排行前 5、最近 5 笔订单。
import { verifyPassword } from "./_auth.js";
import { ensureSchema } from "./_db.js";

export async function onRequestGet(context) {
  const { request, env } = context;
  const authHeader = request.headers.get("Authorization");
  if (!(await verifyPassword(authHeader, env))) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    await ensureSchema(env);
    const db = env.DB;

    const postRow = await db.prepare(
      "SELECT COUNT(*) as total, SUM(CASE WHEN status='publish' THEN 1 ELSE 0 END) as published, SUM(CASE WHEN status!='publish' THEN 1 ELSE 0 END) as draft, COALESCE(SUM(views),0) as views, COALESCE(SUM(CASE WHEN price_cents > 0 THEN 1 ELSE 0 END),0) as paid_posts FROM posts"
    ).first();

    let orderRow;
    try {
      orderRow = await db.prepare(
        "SELECT COUNT(*) as total, SUM(CASE WHEN status='paid' THEN 1 ELSE 0 END) as paid, SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) as pending, SUM(CASE WHEN status='expired' THEN 1 ELSE 0 END) as expired, COALESCE(SUM(CASE WHEN status='paid' THEN amount_cents ELSE 0 END),0) as revenue FROM orders"
      ).first();
    } catch (e) {
      orderRow = { total: 0, paid: 0, pending: 0, expired: 0, revenue: 0 };
    }

    const since = Date.now() - 7 * 86400000;
    let recentOrderRow;
    try {
      recentOrderRow = await db.prepare(
        "SELECT COUNT(*) as total, SUM(CASE WHEN status='paid' THEN 1 ELSE 0 END) as paid, COALESCE(SUM(CASE WHEN status='paid' THEN amount_cents ELSE 0 END),0) as revenue FROM orders WHERE created_at >= ?"
      ).bind(since).first();
    } catch (e) {
      recentOrderRow = { total: 0, paid: 0, revenue: 0 };
    }

    const topPosts = (await db.prepare(
      "SELECT id, title, views, date, status FROM posts ORDER BY views DESC LIMIT 5"
    ).all()).results || [];

    const byCategory = (await db.prepare(
      "SELECT COALESCE(NULLIF(category,''),'未分类') as name, COUNT(*) as count FROM posts GROUP BY category ORDER BY count DESC"
    ).all()).results || [];

    const bySeries = (await db.prepare(
      "SELECT COALESCE(NULLIF(series,''),'默认系列') as name, COUNT(*) as count FROM posts GROUP BY series ORDER BY count DESC"
    ).all()).results || [];

    // 仪表盘「浏览量统计」：按文章阅读量排行（最多 8 条）
    const byViews = (await db.prepare(
      "SELECT id, title, views FROM posts ORDER BY views DESC LIMIT 8"
    ).all()).results || [];

    // 仪表盘「金额统计」：按文章统计已支付订单金额（最多 8 条）
    let byRevenue = [];
    try {
      byRevenue = (await db.prepare(
        "SELECT COALESCE(p.title, o.post_id) as name, o.post_id, SUM(o.amount_cents) as amount_cents, COUNT(*) as orders FROM orders o LEFT JOIN posts p ON o.post_id = p.id WHERE o.status = 'paid' GROUP BY o.post_id ORDER BY amount_cents DESC LIMIT 8"
      ).all()).results || [];
    } catch (e) {
      byRevenue = [];
    }

    let recentOrders = [];
    try {
      recentOrders = (await db.prepare(
        "SELECT o.id, o.post_id, o.amount_cents, o.channel, o.status, o.created_at, o.paid_at, o.ip, o.pay_type, p.title as post_title FROM orders o LEFT JOIN posts p ON o.post_id = p.id ORDER BY o.created_at DESC LIMIT 5"
      ).all()).results || [];
    } catch (e) {}

    return new Response(JSON.stringify({
      posts: {
        total: postRow?.total || 0,
        published: postRow?.published || 0,
        draft: postRow?.draft || 0,
        views: postRow?.views || 0,
        paid_posts: postRow?.paid_posts || 0,
      },
      orders: {
        total: orderRow?.total || 0,
        paid: orderRow?.paid || 0,
        pending: orderRow?.pending || 0,
        expired: orderRow?.expired || 0,
        revenue_cents: orderRow?.revenue || 0,
      },
      recent7d: {
        total: recentOrderRow?.total || 0,
        paid: recentOrderRow?.paid || 0,
        revenue_cents: recentOrderRow?.revenue || 0,
      },
      top_posts: topPosts,
      by_views: byViews,
      by_revenue: byRevenue,
      by_category: byCategory,
      by_series: bySeries,
      recent_orders: recentOrders,
    }), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
