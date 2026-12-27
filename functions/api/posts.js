async function verifyPassword(password, env) {
  try {
    const row = await env.DB.prepare("SELECT value FROM config WHERE key = 'admin_password'").first();
    if (row && row.value) return password === row.value;
  } catch (e) {}
  return password === env.ADMIN_PASSWORD;
}

// 文章 ID 只允许英文字母/数字/下划线/短横线，长度 1~128。
// 这个 ID 会被直接拼接进多处 HTML（首页卡片 href/title 属性、付费墙按钮的内联 onclick 参数）、
// R2 对象键（posts/{id}.md）以及前端路由 hash，收紧为白名单字符可以从源头上避免管理员账号一旦被盗用、
// 或误操作填入了包含引号/尖括号的 ID 时，在多个渲染位置引入 XSS 或破坏路由/存储路径的问题。
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  // 1. GET 请求
  if (request.method === "GET") {
    try {
      const q = url.searchParams.get("q");
      const category = url.searchParams.get("category");
      const series = url.searchParams.get("series");
      const popularLimit = url.searchParams.get("popular");
      const getNavMeta = url.searchParams.get("get_nav_meta");
      const neighborOf = url.searchParams.get("neighbor_of");

      // 判断是否是管理员后台发起的请求
      const authHeader = request.headers.get("Authorization");
      const isAdmin = await verifyPassword(authHeader, env);

      // A. 获取一二级导航元数据
      if (getNavMeta) {
        // 如果是管理员，获取所有文章一二级关系；游客只获取公开文章的层级
        let query = "SELECT DISTINCT series, category FROM posts";
        if (!isAdmin) query += " WHERE status = 'publish'";

        const { results } = await env.DB.prepare(query).all();
        const navMeta = {};
        results.forEach(row => {
          const s = row.series || "默认系列";
          const c = row.category || "未分类";
          if (!navMeta[s]) navMeta[s] = [];
          if (!navMeta[s].includes(c)) navMeta[s].push(c);
        });
        return new Response(JSON.stringify(navMeta), { headers: { "Content-Type": "application/json" } });
      }

      // A2. 获取某篇文章的“上一篇 / 下一篇”导航：GET /api/posts?neighbor_of={id}
      // 返回 { prev: {id,title}|null, next: {id,title}|null }。
      // 约定：按 date 排序，date 更新（更晚）的文章视为“上一篇”，date 更早的文章视为“下一篇”；
      // 只在已发布（status='publish'）文章范围内查找，不区分请求方是否管理员（公开文章详情页的导航，面向所有访客）。
      if (neighborOf) {
        const cur = await env.DB.prepare("SELECT id, date FROM posts WHERE id = ?").bind(neighborOf).first();
        if (!cur) {
          return new Response(JSON.stringify({ prev: null, next: null }), { headers: { "Content-Type": "application/json" } });
        }
        const prevRow = await env.DB.prepare(
          "SELECT id, title FROM posts WHERE status = 'publish' AND id != ? AND date > ? ORDER BY date ASC LIMIT 1"
        ).bind(neighborOf, cur.date).first();
        const nextRow = await env.DB.prepare(
          "SELECT id, title FROM posts WHERE status = 'publish' AND id != ? AND date < ? ORDER BY date DESC LIMIT 1"
        ).bind(neighborOf, cur.date).first();
        return new Response(JSON.stringify({
          prev: prevRow ? { id: prevRow.id, title: prevRow.title } : null,
          next: nextRow ? { id: nextRow.id, title: nextRow.title } : null,
        }), { headers: { "Content-Type": "application/json" } });
      }

      // B. 获取热门排行 (游客模式下不显示隐藏文章)
      if (popularLimit) {
        const limit = parseInt(popularLimit) || 5;
        const query = isAdmin
          ? "SELECT id, title, date, views, cover FROM posts ORDER BY views DESC LIMIT ?"
          : "SELECT id, title, date, views, cover FROM posts WHERE status = 'publish' ORDER BY views DESC LIMIT ?";

        const { results } = await env.DB.prepare(query).bind(limit).all();
        return new Response(JSON.stringify(results), { headers: { "Content-Type": "application/json" } });
      }

      // C. 标准列表（加入物理权重与状态控制）
      const page = parseInt(url.searchParams.get("page")) || 1;
      const limit = parseInt(url.searchParams.get("limit")) || 12;
      const offset = (page - 1) * limit;

      let whereClause = "";
      let params = [];
      let conditions = [];

      // 游客模式强制过滤掉草稿/隐藏文章
      if (!isAdmin) {
        conditions.push("status = 'publish'");
      }

      if (q) {
        // 关键词搜索：覆盖标题、摘要、正文全文（content_text 为发布时缓存的纯文本正文）
        conditions.push("(title LIKE ? OR summary LIKE ? OR content_text LIKE ?)");
        params.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      if (category) {
        conditions.push("category = ?");
        params.push(category);
      }
      if (series) {
        conditions.push("series = ?");
        params.push(series);
      }

      if (conditions.length > 0) {
        whereClause = " WHERE " + conditions.join(" AND ");
      }

      // 统计数量
      const countResult = await env.DB.prepare(`SELECT COUNT(*) as count FROM posts ${whereClause}`).bind(...params).first();
      const total = countResult ? countResult.count : 0;

      // 核心排序：置顶文章永远最前 (is_pinned DESC)，其次按照权重自大到小排列 (weight DESC)，最后按照日期倒序 (date DESC)
      // 列表接口不返回 content_text（避免数据量过大），只用于搜索过滤。tags 为逗号分隔的标签字符串，供首页卡片可选展示。
      let query = `SELECT id, title, summary, date, views, category, series, cover, layout_mode, status, weight, price_cents, is_pinned, tags FROM posts ${whereClause} ORDER BY is_pinned DESC, weight DESC, date DESC LIMIT ? OFFSET ?`;
      const { results } = await env.DB.prepare(query).bind(...params, limit, offset).all();

      return new Response(JSON.stringify({ results, total, page, limit }), {
        headers: { "Content-Type": "application/json" }
      });

    } catch (err) {
      return new Response(err.message, { status: 500 });
    }
  }

  // 2. POST 请求：保存/编辑文章
  if (request.method === "POST") {
    const authHeader = request.headers.get("Authorization");
    if (!(await verifyPassword(authHeader, env))) {
      return new Response("Unauthorized", { status: 401 });
    }

    try {
      const { id, title, summary, content, date, category, cover, series, layout_mode, status, weight, price_cents, is_pinned, tags } = await request.json();

      if (!id) return new Response("缺少文章 ID", { status: 400 });
      const idStr = String(id);
      if (!ID_PATTERN.test(idStr)) {
        // 仅对“新建文章”强制要求 ID 白名单字符，已存在的历史文章（可能在引入本校验前就使用了其他字符）
        // 仍允许继续编辑保存，避免因为追溯校验而破坏已有内容。
        const existing = await env.DB.prepare("SELECT id FROM posts WHERE id = ?").bind(idStr).first();
        if (!existing) {
          return new Response("文章 ID 只允许使用英文字母、数字、下划线或短横线（1~128 位）", { status: 400 });
        }
      }

      await env.MY_BUCKET.put(`posts/${id}.md`, content, {
        httpMetadata: { contentType: "text/markdown; charset=utf-8" }
      });

      // 缓存一份纯文本正文到 D1，供关键词全文搜索使用（去掉 Markdown 标记符号，截断避免过大）
      const contentText = String(content || "")
        .replace(/<!--paywall-->/gi, " ")
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/[#>*_`~\-\[\]()!]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 20000);

      const priceCents = Math.max(0, parseInt(price_cents) || 0);
      const isPinned = is_pinned ? 1 : 0;
      // 标签：逗号分隔的纯文本，仅做长度限制，不做字符白名单（前端渲染标签时统一走转义/innerText，不会有 XSS 风险）
      const tagsStr = typeof tags === "string" ? tags.trim().slice(0, 500) : "";

      // 保存至 D1 数据库
      await env.DB.prepare(`
        INSERT INTO posts (id, title, summary, date, category, cover, series, layout_mode, status, weight, views, content_text, price_cents, is_pinned, tags) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET title = ?, summary = ?, category = ?, cover = ?, series = ?, layout_mode = ?, status = ?, weight = ?, content_text = ?, price_cents = ?, is_pinned = ?, tags = ?
      `).bind(
        id, title, summary, date, category || '未分类', cover || '', series || '默认系列', layout_mode || 'standard', status || 'publish', parseInt(weight) || 0, contentText, priceCents, isPinned, tagsStr,
        title, summary, category || '未分类', cover || '', series || '默认系列', layout_mode || 'standard', status || 'publish', parseInt(weight) || 0, contentText, priceCents, isPinned, tagsStr
      ).run();

      return new Response(JSON.stringify({ success: true }), { headers: { "Content-Type": "application/json" } });
    } catch (err) {
      return new Response(err.message, { status: 500 });
    }
  }

  return new Response("Method not allowed", { status: 405 });
}
