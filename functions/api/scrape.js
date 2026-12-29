// 文章采集：POST /api/scrape  body: { url }  （管理员鉴权）
// 抓取目标网页，提取标题、纯文本正文与正文中的图片，去掉脚本、样式、广告、导航、分享、评论等干扰内容，
// 返回 { title, summary, content, images, url }。content 为简化后的 Markdown（标题/段落/列表/引用/图片），
// 可直接填入后台编辑器再人工润色。
import { verifyPassword } from "./_auth.js";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

// 明显属于干扰内容的 class/id 关键字（命中则整块移除）
const NOISE_WORDS = new Set([
  'ad', 'ads', 'adv', 'advert', 'adverts', 'advertise', 'advertisement', 'adsbygoogle',
  'banner', 'banners', 'share', 'sharing', 'social', 'sns', 'follow',
  'comment', 'comments', 'reply', 'replies',
  'sidebar', 'side', 'aside', 'related', 'recommend', 'recommended', 'recommends',
  'footer', 'header', 'nav', 'navbar', 'navigation', 'menu', 'breadcrumb', 'breadcrumbs', 'crumb', 'crumbs',
  'copyright', 'toolbar', 'popup', 'modal', 'subscribe', 'newsletter', 'qrcode', 'qr',
  'pagination', 'pager', 'cookie', 'widget', 'widgets', 'sponsor', 'sponsored', 'promo', 'promotion',
  'hot', 'rank', 'ranking', 'tags', 'taglist', 'disclaimer', 'reward', 'donate',
  // 代码高亮 / 终端输出 / 目录 / 跳过导航等容器
  'highlight', 'highlighted', 'language', 'terminal', 'console', 'shell', 'cmd', 'cli', 'output',
  'toc', 'tabs', 'tabpanel', 'skiplink', 'skip',
]);

function isNoisyAttrs(attrs) {
  const values = [...String(attrs).matchAll(/\b(?:class|id|role)\s*=\s*["']([^"']*)["']/gi)]
    .map(m => m[1])
    .join(' ');
  if (!values) return false;
  const tokens = values.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return tokens.some(t => NOISE_WORDS.has(t));
}

function decodeEntities(str) {
  return String(str)
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&hellip;/gi, "…")
    .replace(/&amp;/gi, "&")
    .replace(/&#(\d+);/g, (m, d) => {
      try { return String.fromCharCode(parseInt(d, 10)); } catch (e) { return m; }
    })
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => {
      try { return String.fromCharCode(parseInt(h, 16)); } catch (e) { return m; }
    });
}

function stripNoisyBlocks(html) {
  let out = html;
  // 去掉注释、脚本、样式、内嵌框架、表单控件等
  out = out.replace(/<!--[\s\S]*?-->/g, " ");
  out = out.replace(/<(script|style|noscript|iframe|svg|canvas|form|input|button|select|textarea|template)\b[\s\S]*?<\/\1>/gi, " ");
  out = out.replace(/<(script|style|link|meta)\b[^>]*\/?>/gi, " ");
  // 去掉带干扰 class/id 的 <aside>/<nav>/<footer>/<header> 以及 class/id 命中的标签块
  out = out.replace(/<(aside|nav|footer|header)\b[\s\S]*?<\/\1>/gi, " ");
  // 反复几轮，移除 class/id 命中干扰关键字的容器（含其内部内容）
  for (let i = 0; i < 4; i++) {
    out = out.replace(/<(\w+)([^>]*\b(?:class|id|role)\s*=\s*["'][^"']*["'][^>]*)>([\s\S]*?)<\/\1>/gi, (m, tag, attrs) => {
      if (isNoisyAttrs(attrs)) return " ";
      return m;
    });
  }
  return out;
}

function pickMainHtml(html) {
  const candidates = [
    /<article\b[^>]*>([\s\S]*?)<\/article>/i,
    /<div\b[^>]*(?:id|class)\s*=\s*["'][^"']*(?:article|content|post|entry|main)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i,
    /<main\b[^>]*>([\s\S]*?)<\/main>/i,
  ];
  for (const re of candidates) {
    const m = html.match(re);
    if (m && m[1] && m[1].replace(/<[^>]+>/g, "").trim().length > 200) return m[1];
  }
  const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  return body ? body[1] : html;
}

// 判断是否为正文图片（过滤站点图标、logo、表情、占位图等无用图片）
const USELESS_IMAGE_PATTERN = /(icon|logo|avatar|emoji|emoji?s?\/|sprite|badge|button|btn|arrow|spacer|blank|placeholder|loading|qr|weixin|wechat|weibo|facebook|twitter|linkedin|share|\.svg($|\?))/i;

function isContentImage(src, width, height) {
  if (!src) return false;
  if (/^data:/i.test(src)) return false;
  if (USELESS_IMAGE_PATTERN.test(src)) return false;
  const w = parseInt(width || "0", 10);
  const h = parseInt(height || "0", 10);
  if (w && w < 120) return false;
  if (h && h < 90) return false;
  return true;
}

function absolutize(url, base) {
  try {
    return new URL(url, base).toString();
  } catch (e) {
    return url;
  }
}

function htmlToMarkdown(html, baseUrl, images) {
  let s = html;

  // 代码块与行内代码必须在其它标签展平之前先移除，否则 <li>/<p> 里的代码会被当成正文文本保留下来
  s = s.replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi, (m) => (/<pre\b/i.test(m) ? " " : m));
  s = s.replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, " ");
  s = s.replace(/<code\b[^>]*>[\s\S]*?<\/code>/gi, " ");
  s = s.replace(/<kbd\b[^>]*>[\s\S]*?<\/kbd>/gi, " ");
  s = s.replace(/<samp\b[^>]*>[\s\S]*?<\/samp>/gi, " ");

  // 图片：只保留正文图片，跳过图标/logo/表情/占位图等无用图片
  s = s.replace(/<img\b[^>]*>/gi, (tag) => {
    const attrs = tag;
    let src = (attrs.match(/\b(?:data-src|data-original|data-actualsrc|src)\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
    const width = (attrs.match(/\bwidth\s*=\s*["']?(\d+)/i) || [])[1] || "";
    const height = (attrs.match(/\bheight\s*=\s*["']?(\d+)/i) || [])[1] || "";
    if (!src) return " ";
    src = absolutize(src, baseUrl);
    if (!isContentImage(src, width, height)) return " ";
    const alt = (attrs.match(/\balt\s*=\s*["']([^"']*)["']/i) || [])[1] || "";
    if (!images.includes(src)) images.push(src);
    return `\n\n![${alt.replace(/[\[\]]/g, "")}](${src})\n\n`;
  });

  // 标题
  s = s.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (m, level, inner) => {
    const text = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!text) return " ";
    const lv = Math.min(6, Math.max(2, parseInt(level, 10) + 1)); // 页面 h1 交给标题字段，正文从 h2 开始
    return `\n\n${"#".repeat(lv)} ${text}\n\n`;
  });

  // 列表
  s = s.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (m, inner) => {
    const text = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return text ? `\n- ${text}` : "";
  });

  // 引用 / 代码块
  s = s.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (m, inner) => {
    const text = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return text ? `\n\n> ${text}\n\n` : " ";
  });
  // 代码块 / 行内代码一律移除（采集结果只保留纯文本正文与图片）
  s = s.replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, " ");
  s = s.replace(/<code\b[^>]*>[\s\S]*?<\/code>/gi, " ");

  // 表格：只保留单元格文本，按行拼接
  s = s.replace(/<t([hd])\b[^>]*>([\s\S]*?)<\/t\1>/gi, (m, t, inner) => {
    const text = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return text ? `${text} | ` : "";
  });
  s = s.replace(/<\/tr>/gi, "\n");

  // 加粗 / 斜体
  s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, t, inner) => `**${inner.replace(/<[^>]+>/g, "").trim()}**`);
  s = s.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, t, inner) => `*${inner.replace(/<[^>]+>/g, "").trim()}*`);

  // 段落与换行
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|section|article|tr|ul|ol|table|figure|figcaption)>/gi, "\n\n");
  s = s.replace(/<[^>]+>/g, " ");

  s = decodeEntities(s);
  // 清理多余空白与空行
  s = s.split("\n").map(line => line.replace(/[ \t\u00a0]+/g, " ").trim()).join("\n");
  s = s.replace(/\n{3,}/g, "\n\n");
  // 去掉常见的“本文来自/转载请注明”之类尾注行
  s = s.replace(/^(本文|文章)?\s*(来源|作者|编辑|转载|版权)\s*[:：].*$/gim, "");
  // 去掉残留的代码围栏与纯“复制代码 / Copy code”按钮文字行
  s = s.replace(/^\s*```.*$/gm, "");
  s = s.replace(/^\s*(复制代码|复制|Copy code|Copy)\s*$/gim, "");
  // 修复因移除代码块留下的悬空句号，并去掉只剩文件名/标点的无意义行
  s = s.replace(/[ \t]+\.(?=\s|$)/g, ".");
  s = s.split("\n").filter(line => {
    const t = line.trim();
    if (!t) return true;
    if (/^[-*_]{2,}$/.test(t)) return false;
    if (/^[\w./-]+\.(js|ts|tsx|jsx|json|md|sh|bash|yaml|yml|toml|css|html|txt|env)$/i.test(t)) return false;
    return true;
  }).join("\n");
  s = s.replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const authHeader = request.headers.get("Authorization");
  if (!(await verifyPassword(authHeader, env))) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const { url } = await request.json();
    if (!url || !/^https?:\/\//i.test(String(url))) {
      return new Response("请填写以 http:// 或 https:// 开头的完整网址", { status: 400 });
    }

    const res = await fetch(url, {
      headers: {
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
      },
      redirect: "follow",
    });
    if (!res.ok) {
      return new Response(`抓取失败：目标页面返回 ${res.status}`, { status: 502 });
    }
    const ct = res.headers.get("content-type") || "";
    if (!/text\/html|application\/xhtml/i.test(ct)) {
      return new Response("目标地址不是网页（仅支持采集 HTML 页面）", { status: 400 });
    }

    let html = await res.text();
    if (html.length > 3_000_000) html = html.slice(0, 3_000_000);

    // 标题
    const titleRaw =
      (html.match(/<meta[^>]+property\s*=\s*["']og:title["'][^>]*content\s*=\s*["']([^"']+)["']/i) || [])[1] ||
      (html.match(/<meta[^>]+name\s*=\s*["']twitter:title["'][^>]*content\s*=\s*["']([^"']+)["']/i) || [])[1] ||
      (html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1] ||
      "";
    let title = decodeEntities(titleRaw).replace(/\s+/g, " ").trim();
    // 去掉标题里的站点名尾巴，如 “xxx - 某某博客”
    title = title.replace(/\s*[-_|–—]\s*[^-_|–—]{1,30}$/u, (m) => (/^[\s]*[-_|–—]\s*(首页|官网|博客|网站)?\s*$/u.test(m) ? m : "")) || title;

    const mainHtml = stripNoisyBlocks(pickMainHtml(html));
    const images = [];
    let content = htmlToMarkdown(mainHtml, url, images);
    if (content.length < 60) {
      // 备用：对整页再试一次
      content = htmlToMarkdown(stripNoisyBlocks(html), url, images);
    }
    if (!title) title = content.replace(/[#>*`\-\!\[\]()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);

    const plain = content
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/[#>*`~\[\]()!]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const summary = plain.slice(0, 120);

    return new Response(JSON.stringify({
      url,
      title: title.slice(0, 120),
      summary,
      content,
      images,
      cover: images[0] || "",
      length: plain.length,
    }), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response("采集失败：" + err.message, { status: 500 });
  }
}
