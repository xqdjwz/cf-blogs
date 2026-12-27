// 订单管理（后台专用，需要管理员密码鉴权，复用与其他后台接口一致的 verifyPassword 模式）
// GET  /api/orders?status=&page=&limit=   -> 列表，支持按状态筛选与分页
// POST /api/orders  body: { orderId, action: 'mark_paid' }  -> 管理员人工对账，手动标记订单已支付
async function verifyPassword(password, env) {
  try {
    const row = await env.DB.prepare("SELECT value FROM config WHERE key = 'admin_password'").first();
    if (row && row.value) return password === row.value;
  } catch (e) {}
  return password === env.ADMIN_PASSWORD;
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  const authHeader = request.headers.get("Authorization");
  if (!(await verifyPassword(authHeader, env))) {
    return new Response("Unauthorized", { status: 401 });
  }

  if (request.method === "GET") {
    try {
      const status = url.searchParams.get("status") || "";
      const page = parseInt(url.searchParams.get("page")) || 1;
      const limit = parseInt(url.searchParams.get("limit")) || 20;
      const offset = (page - 1) * limit;

      let where = "";
      let params = [];
      if (status) {
        where = " WHERE o.status = ?";
        params.push(status);
      }

      const countRow = await env.DB.prepare(`SELECT COUNT(*) as count FROM orders o ${where}`).bind(...params).first();
      const total = countRow ? countRow.count : 0;

      const query = `
        SELECT o.id, o.post_id, o.amount_cents, o.channel, o.status, o.trade_no, o.created_at, o.paid_at,
               p.title as post_title
        FROM orders o
        LEFT JOIN posts p ON o.post_id = p.id
        ${where}
        ORDER BY o.created_at DESC
        LIMIT ? OFFSET ?
      `;
      const { results } = await env.DB.prepare(query).bind(...params, limit, offset).all();

      return new Response(JSON.stringify({ results, total, page, limit }), {
        headers: { "Content-Type": "application/json" }
      });
    } catch (err) {
      return new Response(err.message, { status: 500 });
    }
  }

  if (request.method === "POST") {
    try {
      const { orderId, action } = await request.json();
      if (!orderId) return new Response("Missing orderId", { status: 400 });

      if (action === "mark_paid") {
        await env.DB.prepare(
          "UPDATE orders SET status='paid', paid_at=? WHERE id=? AND status!='paid'"
        ).bind(Date.now(), orderId).run();
        return new Response(JSON.stringify({ success: true }), { headers: { "Content-Type": "application/json" } });
      }

      return new Response("Unknown action", { status: 400 });
    } catch (err) {
      return new Response(err.message, { status: 500 });
    }
  }

  return new Response("Method not allowed", { status: 405 });
}
