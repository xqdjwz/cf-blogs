// 导入博客备份文章：POST /api/import  （管理员鉴权）
// 支持：
//   - WordPress 导出文件 WXR（.xml，后台「工具 → 导出」得到的 XML）
//   - Typecho 数据库备份（.sql，包含 typecho_contents 表的 INSERT 语句）
// body: { type: "auto" | "wordpress" | "typecho", content: "文件文本内容", status: "publish" | "draft" }
// 文章 ID 自动分配为纯数字（接续现有最大数字 ID），已存在相同标题的旧文章会跳过，避免重复导入。
import { verifyPassword } from "./_auth.js";
import { ensureSchema, getBucket } from "./_db.js";

function decodeEntities(str) {
  return String(str ?? "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (m, d) => { try { return String.fromCharCode(parseInt(d, 10)); } catch (e) { return m; } });
}

function stripTags(html) {
  return decodeEntities(String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ").trim();
}

function stripDangerousHtml(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

function firstImage(html) {
  const m = String(html || "").match(/<img[^>]+src=["']([^"']+)["']/i);
  return m ? m[1] : "";
}

function extractCdata(xml) {
  let s = String(xml || "").trim();
  const m = s.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (m) s = m[1];
  return s;
}

function tagValue(block, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = block.match(re);
  if (!m) return "";
  return decodeEntities(extractCdata(m[1]));
}

// ---------------- WordPress WXR ----------------
function parseWordPress(xml) {
  const posts = [];
  const items = String(xml).match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const item of items) {
    const postType = tagValue(item, "wp:post_type") || "post";
    if (postType !== "post") continue; // 跳过附件、页面、导航菜单等
    const status = (tagValue(item, "wp:status") || "publish").toLowerCase();
    if (!["publish", "draft", "pending", "private"].includes(status)) continue;
    const title = tagValue(item, "title").trim();
    const rawContent = extractCdata((item.match(/<content:encoded>([\s\S]*?)<\/content:encoded>/i) || [])[1] || "");
    const content = stripDangerousHtml(rawContent).trim();
    if (!title && !content) continue;
    const excerpt = tagValue(item, "excerpt:encoded").trim();
    const dateRaw = tagValue(item, "wp:post_date") || tagValue(item, "wp:post_date_gmt") || "";
    const date = /^\d{4}-\d{2}-\d{2}/.test(dateRaw) ? dateRaw.slice(0, 10) : new Date().toISOString().slice(0, 10);

    let category = "";
    const cats = [...item.matchAll(/<category\s+domain="category"[^>]*>([\s\S]*?)<\/category>/gi)].map(m => decodeEntities(extractCdata(m[1])).trim()).filter(Boolean);
    if (cats.length) category = cats[0];
    const tags = [...item.matchAll(/<category\s+domain="post_tag"[^>]*>([\s\S]*?)<\/category>/gi)].map(m => decodeEntities(extractCdata(m[1])).trim()).filter(Boolean);

    const summary = excerpt ? stripTags(excerpt).slice(0, 200) : stripTags(content).slice(0, 120);
    const cover = firstImage(content);
    posts.push({
      title: title.slice(0, 200),
      summary,
      content,
      date,
      category,
      tags: tags.join(","),
      cover,
      status: status === "publish" ? "publish" : "draft",
    });
  }
  return posts;
}

// ---------------- Typecho SQL 备份 ----------------
// 解析 INSERT INTO ... VALUES (...),(...) 的元组，支持字符串转义、NULL、数字
function parseSqlTuples(valuesText) {
  const tuples = [];
  let i = 0;
  const n = valuesText.length;
  while (i < n) {
    while (i < n && /[\s,]/.test(valuesText[i])) i++;
    if (i >= n || valuesText[i] !== "(") break;
    i++;
    const row = [];
    while (i < n) {
      while (i < n && /\s/.test(valuesText[i])) i++;
      if (valuesText[i] === "'") {
        i++;
        let val = "";
        while (i < n) {
          const ch = valuesText[i];
          if (ch === "\\") { val += valuesText[i + 1] ?? ""; i += 2; continue; }
          if (ch === "'") {
            if (valuesText[i + 1] === "'") { val += "'"; i += 2; continue; }
            i++; break;
          }
          val += ch; i++;
        }
        row.push(val);
      } else {
        let raw = "";
        while (i < n && valuesText[i] !== "," && valuesText[i] !== ")") { raw += valuesText[i]; i++; }
        raw = raw.trim();
        row.push(/^null$/i.test(raw) ? null : (/^-?\d+$/.test(raw) ? parseInt(raw, 10) : raw));
      }
      while (i < n && /\s/.test(valuesText[i])) i++;
      if (valuesText[i] === ",") { i++; continue; }
      if (valuesText[i] === ")") { i++; break; }
      if (i >= n) break;
    }
    tuples.push(row);
  }
  return tuples;
}

function parseTypecho(sql) {
  const text = String(sql);
  const tables = {};
  const insertRe = /INSERT\s+INTO\s+`?([\w]+)`?\s*(\(([^)]+)\))?\s*VALUES\s*/gi;
  let m;
  while ((m = insertRe.exec(text)) !== null) {
    const table = m[1];
    if (!/contents|metas|relationships/i.test(table)) continue;
    let cols = m[3] ? m[3].split(",").map(c => c.trim().replace(/`/g, "")) : null;
    if (!cols) {
      if (/contents$/i.test(table)) cols = ["cid","title","slug","created","modified","text","order","authorId","template","type","status","password","commentsNum","allowComment","allowPing","allowFeed","parent"];
      else if (/metas$/i.test(table)) cols = ["mid","name","slug","type","description","count","order","parent"];
      else if (/relationships$/i.test(table)) cols = ["cid","mid"];
    }
    // 找到这条 INSERT 的结束位置（分号）
    const start = insertRe.lastIndex;
    let end = text.indexOf(";", start);
    if (end === -1) end = text.length;
    const valuesText = text.slice(start, end);
    insertRe.lastIndex = end;
    const tuples = parseSqlTuples(valuesText);
    if (!tables[table]) tables[table] = { cols, rows: [] };
    if (!tables[table].cols && cols) tables[table].cols = cols;
    tables[table].rows.push(...tuples);
  }

  // 定位三张表（前缀可能不同，例如 typecho_contents / blog_contents）
  const findTable = (suffix) => {
    const key = Object.keys(tables).find(k => k.toLowerCase().endsWith(suffix));
    return key ? tables[key] : null;
  };
  const contentsT = findTable("contents");
  if (!contentsT) return [];

  const colIndex = (t, names) => {
    const cols = (t.cols || []).map(c => c.toLowerCase());
    for (const name of names) {
      const idx = cols.indexOf(name);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const metasT = findTable("metas");
  const relT = findTable("relationships");
  const metaMap = new Map(); // mid -> { name, type }
  if (metasT) {
    const iMid = colIndex(metasT, ["mid"]);
    const iName = colIndex(metasT, ["name"]);
    const iType = colIndex(metasT, ["type"]);
    metasT.rows.forEach(r => {
      if (iMid >= 0 && iName >= 0) metaMap.set(String(r[iMid]), { name: r[iName], type: iType >= 0 ? r[iType] : "" });
    });
  }
  const cidCategories = new Map(); // cid -> [category names]
  if (relT) {
    const iCid = colIndex(relT, ["cid"]);
    const iMid = colIndex(relT, ["mid"]);
    relT.rows.forEach(r => {
      const meta = metaMap.get(String(r[iMid]));
      if (!meta) return;
      const cid = String(r[iCid]);
      if (!cidCategories.has(cid)) cidCategories.set(cid, []);
      if (meta.type === "category") cidCategories.get(cid).push(meta.name);
    });
  }

  const iCid = colIndex(contentsT, ["cid"]);
  const iTitle = colIndex(contentsT, ["title"]);
  const iCreated = colIndex(contentsT, ["created"]);
  const iText = colIndex(contentsT, ["text"]);
  const iType = colIndex(contentsT, ["type"]);
  const iStatus = colIndex(contentsT, ["status"]);

  const posts = [];
  contentsT.rows.forEach(r => {
    const type = iType >= 0 ? String(r[iType] || "post") : "post";
    if (type !== "post") return; // 跳过页面/附件/草稿修订
    const title = String(r[iTitle] || "").trim();
    const content = stripDangerousHtml(String(r[iText] || "")).trim();
    if (!title && !content) return;
    const created = Number(r[iCreated]) || 0;
    const date = created ? new Date(created * 1000 + 8 * 3600 * 1000).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const statusRaw = iStatus >= 0 ? String(r[iStatus] || "publish") : "publish";
    const cid = iCid >= 0 ? String(r[iCid]) : "";
    const cats = cidCategories.get(cid) || [];
    posts.push({
      title: title.slice(0, 200),
      summary: stripTags(content).slice(0, 120),
      content,
      date,
      category: cats[0] || "",
      tags: "",
      cover: firstImage(content),
      status: statusRaw === "publish" ? "publish" : "draft",
    });
  });
  return posts;
}

function detectType(content, type) {
  if (type === "wordpress" || type === "typecho") return type;
  const head = String(content || "").slice(0, 4000);
  if (/<rss[\s>]/i.test(head) || /<wp:post_type>/i.test(String(content || "").slice(0, 20000))) return "wordpress";
  if (/INSERT\s+INTO\s+`?[\w]*contents`?/i.test(content)) return "typecho";
  if (/<\?xml[\s\S]*<rss/i.test(head)) return "wordpress";
  return "";
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const authHeader = request.headers.get("Authorization");
  if (!(await verifyPassword(authHeader, env))) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    await ensureSchema(env);
    const body = await request.json();
    const rawContent = String(body.content || "");
    const forceStatus = body.status === "draft" ? "draft" : (body.status === "publish" ? "publish" : "");
    if (!rawContent.trim()) return new Response("备份文件内容为空", { status: 400 });
    if (rawContent.length > 30_000_000) return new Response("备份文件过大（超过 30MB），请拆分后再导入", { status: 400 });

    const type = detectType(rawContent, body.type);
    if (!type) return new Response("无法识别备份格式：目前支持 WordPress 导出 XML（WXR）与 Typecho 数据库备份 SQL（.sql）", { status: 400 });

    let parsed = type === "wordpress" ? parseWordPress(rawContent) : parseTypecho(rawContent);
    if (parsed.length === 0) {
      return new Response(type === "wordpress" ? "未在 WordPress 备份中找到文章（仅导入 post 类型）" : "未在 Typecho 备份中找到 typecho_contents 表的文章数据", { status: 400 });
    }
    if (parsed.length > 2000) parsed = parsed.slice(0, 2000);

    // 现有文章 ID 与标题（用于分配纯数字 ID、跳过重复标题）
    const existingRows = (await env.DB.prepare("SELECT id, title FROM posts").all()).results || [];
    let maxNum = 0;
    const usedIds = new Set();
    const existingTitles = new Set();
    existingRows.forEach(r => {
      usedIds.add(String(r.id));
      if (/^\d+$/.test(String(r.id))) maxNum = Math.max(maxNum, parseInt(r.id, 10));
      if (r.title) existingTitles.add(String(r.title).trim());
    });

    const bucket = getBucket(env);
    const stmt = env.DB.prepare(
      "INSERT INTO posts (id, title, summary, date, category, cover, series, layout_mode, status, weight, views, content_text, price_cents, is_pinned, tags, content_md) VALUES (?, ?, ?, ?, ?, ?, ?, 'standard', ?, 0, 0, ?, 0, 0, ?, ?) ON CONFLICT(id) DO UPDATE SET title=?, summary=?, date=?, category=?, cover=?, series=?, status=?, content_text=?, tags=?, content_md=?"
    );

    const stmts = [];
    let imported = 0, skipped = 0;
    for (const p of parsed) {
      const title = String(p.title || "").trim() || "无标题文章";
      if (existingTitles.has(title)) { skipped += 1; continue; }
      let id = "";
      maxNum += 1;
      while (usedIds.has(String(maxNum))) maxNum += 1;
      id = String(maxNum);
      usedIds.add(id);
      existingTitles.add(title);

      const content = String(p.content || "");
      const contentText = content
        .replace(/<[^>]+>/g, " ")
        .replace(/<!--paywall-->/gi, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 20000);
      const contentMd = content.slice(0, 200000);
      const status = forceStatus || p.status || "publish";
      const summary = String(p.summary || "").slice(0, 300);
      const date = p.date || new Date().toISOString().split("T")[0];
      const category = p.category || "未分类";
      const cover = p.cover || "";
      const tags = String(p.tags || "").slice(0, 500);

      if (bucket) {
        try {
          await bucket.put(`posts/${id}.md`, contentMd, { httpMetadata: { contentType: "text/markdown; charset=utf-8" } });
        } catch (e) {}
      }

      stmts.push(stmt.bind(
        id, title, summary, date, category, cover, "默认系列", status, contentText, tags, contentMd,
        title, summary, date, category, cover, "默认系列", status, contentText, tags, contentMd
      ));
      imported += 1;
    }

    for (let i = 0; i < stmts.length; i += 20) {
      await env.DB.batch(stmts.slice(i, i + 20));
    }

    return new Response(JSON.stringify({
      success: true,
      type,
      parsed: parsed.length,
      imported,
      skipped,
      ids: [],
    }), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response("导入失败：" + err.message, { status: 500 });
  }
}
