// 后台仪表盘统计：GET /api/stats  （管理员鉴权）
// 返回文章数量（总数/已发布/草稿）、总阅读量、订单数量（按状态）、总收入、近 7 天收入/订单、
// 分类/系列文章数分布、阅读量排行前 5、最近 5 笔订单。
import { verifyPassword } from "./_auth.js";
import { ensureSchema } from "./_db.js";
import { countryLabel } from "./_visit.js";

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

    // 仪表盘「近 30 天浏览量 / 金额统计」：按天汇总全站所有文章的数据（东八区日期）
    const dayKey = (ms) => new Date(Number(ms) + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const days = [];
    for (let i = 29; i >= 0; i--) days.push(dayKey(Date.now() - i * 86400000));
    const startDay = days[0];
    const startMs = new Date(startDay + "T00:00:00+08:00").getTime();

    const viewsByDay = {};
    try {
      const rows = (await db.prepare(
        "SELECT day, views FROM view_stats WHERE day >= ?"
      ).bind(startDay).all()).results || [];
      rows.forEach(r => { viewsByDay[r.day] = Number(r.views) || 0; });
    } catch (e) {}
    const dailyViews = days.map(d => ({ date: d, value: viewsByDay[d] || 0 }));
    const views30d = dailyViews.reduce((a, b) => a + b.value, 0);

    const revenueByDay = {};
    try {
      const rows = (await db.prepare(
        "SELECT paid_at, amount_cents FROM orders WHERE status = 'paid' AND paid_at >= ?"
      ).bind(startMs).all()).results || [];
      rows.forEach(r => {
        const d = dayKey(r.paid_at);
        revenueByDay[d] = (revenueByDay[d] || 0) + (Number(r.amount_cents) || 0);
      });
    } catch (e) {}
    const dailyRevenue = days.map(d => ({ date: d, value: revenueByDay[d] || 0 }));
    const revenue30dCents = dailyRevenue.reduce((a, b) => a + b.value, 0);

    // 访问来源统计（近 30 天，全站）：国家/地区、来源渠道、设备、系统、浏览器、访问路径
    const visitRows = [];
    try {
      const res = await db.prepare(
        "SELECT country, region, city, referrer, device, os, browser, path, SUM(count) as count FROM visit_stats WHERE day >= ? GROUP BY country, region, city, referrer, device, os, browser, path"
      ).bind(startDay).all();
      (res.results || []).forEach(r => visitRows.push(r));
    } catch (e) {}

    const sumBy = (keyFn, limit) => {
      const map = new Map();
      let total = 0;
      visitRows.forEach(r => {
        const c = Number(r.count) || 0;
        total += c;
        const keys = keyFn(r);
        (Array.isArray(keys) ? keys : [keys]).forEach(k => {
          if (!k) return;
          map.set(k, (map.get(k) || 0) + c);
        });
      });
      const arr = [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
      return { total, items: arr.slice(0, limit || 10) };
    };

    const byCountry = sumBy(r => countryLabel(r.country), 12);
    const byReferrer = sumBy(r => r.referrer || "直接访问", 10);
    const byDevice = sumBy(r => r.device || "其他", 6);
    const byOS = sumBy(r => r.os || "其他", 8);
    const byBrowser = sumBy(r => r.browser || "其他", 8);
    const byPath = sumBy(r => r.path || "/", 10);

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
      daily_views: dailyViews,
      daily_revenue: dailyRevenue,
      views_30d: views30d,
      revenue_30d_cents: revenue30dCents,
      by_category: byCategory,
      by_series: bySeries,
      visits: {
        total: byCountry.total,
        by_country: byCountry.items,
        by_referrer: byReferrer.items,
        by_device: byDevice.items,
        by_os: byOS.items,
        by_browser: byBrowser.items,
        by_path: byPath.items,
      },
      recent_orders: recentOrders,
    }), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
