// 订单管理（后台专用，需要管理员密码鉴权，复用与其他后台接口一致的 verifyPassword 模式）
// GET  /api/orders?status=&q=&page=&limit=   -> 列表，支持按状态筛选、关键词搜索（订单号/交易号/IP）与分页
// POST /api/orders  body: { orderId, action: 'mark_paid' }  -> 管理员人工对账，手动标记订单已支付
// POST /api/orders  body: { action: 'cleanup', scope: 'unpaid'|'expired'|'pending'|'paid'|'all'|'older', days }  -> 一键清理订单
import { verifyPassword } from "./_auth.js";
import { ensureSchema, expireStaleOrders } from "./_db.js";

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  const authHeader = request.headers.get("Authorization");
  if (!(await verifyPassword(authHeader, env))) {
    return new Response("Unauthorized", { status: 401 });
  }

  if (request.method === "GET") {
    try {
      await ensureSchema(env);
      await expireStaleOrders(env);
      const status = url.searchParams.get("status") || "";
      const q = (url.searchParams.get("q") || "").trim();
      const page = parseInt(url.searchParams.get("page")) || 1;
      const limit = parseInt(url.searchParams.get("limit")) || 20;
      const offset = (page - 1) * limit;

      const conditions = [];
      const params = [];
      if (status) {
        conditions.push("o.status = ?");
        params.push(status);
      }
      if (q) {
        conditions.push("(o.id LIKE ? OR o.trade_no LIKE ? OR o.ip LIKE ? OR o.post_id LIKE ?)");
        const like = `%${q}%`;
        params.push(like, like, like, like);
      }
      const where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";

      const countRow = await env.DB.prepare(`SELECT COUNT(*) as count FROM orders o ${where}`).bind(...params).first();
      const total = countRow ? countRow.count : 0;

      let query = `
        SELECT o.id, o.post_id, o.amount_cents, o.channel, o.status, o.trade_no, o.created_at, o.paid_at,
               o.ip, o.pay_type,
               p.title as post_title
        FROM orders o
        LEFT JOIN posts p ON o.post_id = p.id
        ${where}
        ORDER BY o.created_at DESC
        LIMIT ? OFFSET ?
      `;
      let results;
      try {
        results = (await env.DB.prepare(query).bind(...params, limit, offset).all()).results;
      } catch (e) {
        // 兼容尚未补齐 ip / pay_type 字段的旧表
        query = query.replace("o.ip, o.pay_type,", "'' as ip, '' as pay_type,");
        results = (await env.DB.prepare(query).bind(...params, limit, offset).all()).results;
      }

      return new Response(JSON.stringify({ results, total, page, limit }), {
        headers: { "Content-Type": "application/json" }
      });
    } catch (err) {
      return new Response(err.message, { status: 500 });
    }
  }

  if (request.method === "POST") {
    try {
      await ensureSchema(env);
      const { orderId, action, scope, days } = await request.json();

      if (action === "mark_paid") {
        if (!orderId) return new Response("Missing orderId", { status: 400 });
        await env.DB.prepare(
          "UPDATE orders SET status='paid', paid_at=? WHERE id=? AND status!='paid'"
        ).bind(Date.now(), orderId).run();
        return new Response(JSON.stringify({ success: true }), { headers: { "Content-Type": "application/json" } });
      }

      if (action === "cleanup") {
        let where = "";
        let params = [];
        if (scope === "unpaid") {
          where = " WHERE status != 'paid'";
        } else if (scope === "expired") {
          where = " WHERE status = 'expired'";
        } else if (scope === "pending") {
          where = " WHERE status = 'pending'";
        } else if (scope === "paid") {
          where = " WHERE status = 'paid'";
        } else if (scope === "older") {
          const d = Math.max(1, parseInt(days) || 30);
          where = " WHERE created_at < ?";
          params = [Date.now() - d * 86400000];
        } else if (scope === "all") {
          where = "";
        } else {
          return new Response("Unknown cleanup scope", { status: 400 });
        }

        const countRow = await env.DB.prepare(`SELECT COUNT(*) as count FROM orders ${where}`).bind(...params).first();
        const deleted = countRow ? countRow.count : 0;
        await env.DB.prepare(`DELETE FROM orders ${where}`).bind(...params).run();

        return new Response(JSON.stringify({ success: true, deleted }), {
          headers: { "Content-Type": "application/json" }
        });
      }

      return new Response("Unknown action", { status: 400 });
    } catch (err) {
      return new Response(err.message, { status: 500 });
    }
  }

  return new Response("Method not allowed", { status: 405 });
}
