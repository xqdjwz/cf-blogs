// 文章采集：POST /api/scrape  body: { url }  （管理员鉴权）
// 抓取目标网页，提取标题、纯文本正文与正文中的图片，去掉脚本、样式、广告、导航、分享、评论等干扰内容，
// 返回 { title, summary, content, images, url }。content 为简化后的 Markdown（标题/段落/列表/引用/图片），
// 可直接填入后台编辑器再人工润色。
import { verifyPassword } from "./_auth.js";
import { getBucket } from "./_db.js";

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
  // 常见站点 UI/代码组件容器（只移除明确的按钮/代码外壳，避免误删正文卡片或提示块）
  'codeblock', 'codegroup', 'codetab', 'copybutton', 'copybtn', 'copy',
  'actionbar', 'actions', 'buttons', 'fileheader', 'tablist',
  // 文章头部/尾部的元信息容器
  'meta', 'byline', 'author',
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

// ---- 轻量 DOM 解析：用于准确定位正文容器、排除评论/侧栏/导航/Vue 模板等噪音 ----
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const NOISE_TAGS = new Set(["script", "style", "noscript", "template", "svg", "canvas", "iframe", "object", "embed", "form", "button", "select", "textarea", "input", "nav", "aside", "footer", "header"]);
const RAW_TEXT_TAGS = new Set(["script", "style", "noscript", "template"]);
const P_BLOCK_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "td"]);
const TAG_TOKEN_RE = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[^>]*>|<\/([a-zA-Z0-9:-]+)\s*>|<([a-zA-Z0-9:-]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/gi;

function parseDom(html) {
  const root = { tag: "#root", attrs: "", children: [], parent: null };
  const stack = [root];
  const re = new RegExp(TAG_TOKEN_RE.source, "gi");
  let m;
  while ((m = re.exec(html))) {
    if (m[0].startsWith("<!--") || m[0].startsWith("<!")) continue;
    if (m[1]) {
      const tag = m[1].toLowerCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const attrs = m[3] || "";
      const node = { tag, attrs, children: [], parent: stack[stack.length - 1] };
      stack[stack.length - 1].children.push(node);
      const selfClose = /\/\s*$/.test(attrs) || VOID_TAGS.has(tag);
      if (!selfClose) {
        if (RAW_TEXT_TAGS.has(tag)) {
          const closeRe = new RegExp(`<\\/${tag}\\s*>`, "i");
          const cm = html.slice(re.lastIndex).match(closeRe);
          if (cm) re.lastIndex += cm.index + cm[0].length;
        } else {
          stack.push(node);
        }
      }
    } else if (m[4]) {
      stack[stack.length - 1].children.push({ tag: "#text", text: m[4] });
    }
  }
  return root;
}

function isNoiseDomNode(node) {
  if (node.tag === "#text" || node.tag === "#root") return false;
  if (node.tag === "html" || node.tag === "body") return false;
  if (NOISE_TAGS.has(node.tag)) return true;
  if (isNoisyAttrs(node.attrs)) return true;
  // Vue/小程序模板节点：带 v-if / v-for / @click / :class 等未渲染指令，内容通常是 {{ ... }}，不是真实正文
  if (/\s(?:v-[a-z-]+|:[a-zA-Z][\w-]*|@[a-zA-Z][\w.-]*)/.test(" " + node.attrs)) return true;
  return false;
}

function domMetrics(node, inP, inA) {
  if (node.tag === "#text") {
    const t = node.text.replace(/\s+/g, " ").trim();
    const len = t.length;
    return { textLen: len, pLen: inP ? len : 0, linkLen: inA ? len : 0, imgCount: 0 };
  }
  if (node.tag !== "#root" && isNoiseDomNode(node)) {
    return { textLen: 0, pLen: 0, linkLen: 0, imgCount: 0 };
  }
  if (node.tag === "img") {
    return { textLen: 0, pLen: 0, linkLen: 0, imgCount: 1 };
  }
  const nextInP = inP || P_BLOCK_TAGS.has(node.tag);
  const nextInA = inA || node.tag === "a";
  let textLen = 0, pLen = 0, linkLen = 0, imgCount = 0;
  for (const child of node.children || []) {
    const r = domMetrics(child, nextInP, nextInA);
    textLen += r.textLen;
    pLen += r.pLen;
    linkLen += r.linkLen;
    imgCount += r.imgCount;
  }
  return { textLen, pLen, linkLen, imgCount };
}

// 把选中的正文节点重新序列化为干净的 HTML（去掉噪音节点与无关属性，只保留正文结构与图片属性）
function serializeClean(node) {
  if (node.tag === "#text") return node.text;
  if (node.tag === "#root") return (node.children || []).map(serializeClean).join("");
  if (isNoiseDomNode(node)) return "";
  if (node.tag === "img") return `<img ${node.attrs}>`;
  if (VOID_TAGS.has(node.tag)) return `<${node.tag}>`;
  const inner = (node.children || []).map(serializeClean).join("");
  return `<${node.tag}>${inner}</${node.tag}>`;
}

const STRONG_CONTENT_HINT_RE = /(?:wp-posts-content|entry-content|article-content|post-content|post-body|article-body|rich_media_content|markdown-body|content-body|single-content|detail-content|news-content|article__content|post__content|article_content|post_content|main-content)/i;
const CONTENT_HINT_RE = /(?:wp-posts-content|entry-content|article-content|post-content|post-body|article-body|rich_media_content|markdown-body|content-body|single-content|detail-content|news-content|article__content|post__content|article_content|post_content|main-content|article|content)/i;

// 统计候选节点自身的可见文字/段落文字/链接文字/图片数量（节点本身即使 class 带 widget 等词也照常统计）
function measureCandidate(node) {
  const inP = P_BLOCK_TAGS.has(node.tag);
  const inA = node.tag === "a";
  let textLen = 0, pLen = 0, linkLen = 0, imgCount = 0;
  for (const child of node.children || []) {
    const r = domMetrics(child, inP, inA);
    textLen += r.textLen;
    pLen += r.pLen;
    linkLen += r.linkLen;
    imgCount += r.imgCount;
  }
  return { textLen, pLen, linkLen, imgCount };
}

// 选择正文容器：优先常见正文 class/id，并按段落文字量评分，排除评论/侧栏/导航/模板节点
function pickMainNode(root) {
  let best = null;
  let bestScore = -Infinity;
  const visit = (node) => {
    if (node.tag === "#text" || node.tag === "#root") {
      for (const c of node.children || []) visit(c);
      return;
    }
    const attrs = node.attrs || "";
    const isStrong = STRONG_CONTENT_HINT_RE.test(attrs);
    const skipSelf = isNoiseDomNode(node) && !isStrong;
    if (!skipSelf && ["article", "main", "div", "section", "td"].includes(node.tag) && CONTENT_HINT_RE.test(attrs)) {
      const m = measureCandidate(node);
      if (m.textLen >= 150) {
        const baseText = m.pLen > 0 ? m.pLen : m.textLen;
        const extraText = Math.max(0, m.textLen - m.pLen);
        const score = baseText * 1.2 - m.linkLen * 0.8 - extraText * 0.15
          + (isStrong ? 2500 : 0)
          + (node.tag === "article" ? 1000 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = node;
        }
      }
    }
    // 即使外层容器带 widget/header 等词，也继续向内寻找真正的正文容器
    for (const c of node.children || []) visit(c);
  };
  visit(root);
  return best;
}

function pickMainHtml(html) {
  const root = parseDom(html);
  const best = pickMainNode(root);
  if (best) return serializeClean(best);
  const body = findFirst(root, "body");
  return serializeClean(body || root);
}

function findFirst(node, tag) {
  if (node.tag === tag) return node;
  for (const c of node.children || []) {
    const found = findFirst(c, tag);
    if (found) return found;
  }
  return null;
}

// 正文容器里没有图片时，取页面上第一张像样的主图（例如商品主图），只保留这一张
function pickMainPageImage(html, baseUrl) {
  const root = parseDom(html);
  const start = findFirst(root, "main") || findFirst(root, "body") || root;
  let found = null;
  // 找主图时只跳过明确的干扰区块（侧栏/评论/广告/导航等）和 Vue 模板，避免把商品头部里的主图也跳过
  const skipFallbackNode = (node) => {
    if (node.tag !== "#text" && NOISE_TAGS.has(node.tag) && node.tag !== "div") return true;
    if (/\s(?:v-[a-z-]+|:[a-zA-Z][\w-]*|@[a-zA-Z][\w.-]*)/.test(" " + (node.attrs || ""))) return true;
    const tokens = ((node.attrs || "").match(/\b(?:class|id)\s*=\s*["']([^"']*)["']/gi) || []).join(" ").toLowerCase().split(/[^a-z0-9]+/);
    return tokens.some(t => ["sidebar", "comment", "comments", "ad", "ads", "share", "footer", "nav", "navbar", "qrcode", "avatar", "login", "modal", "popup", "menu"].includes(t));
  };
  const visit = (node) => {
    if (found || node.tag === "#text") return;
    if (node !== start && skipFallbackNode(node)) return;
    if (node.tag === "img") {
      const tag = node.attrs || "";
      let src = (tag.match(/\b(?:data-src|data-original|data-actualsrc|src)\s*=\s*["']([^"']+)["']/i) || [])[1] || "";
      if (!src) return;
      src = absolutize(src, baseUrl);
      const width = (tag.match(/\bwidth\s*=\s*["']?(\d+)/i) || [])[1] || "";
      const height = (tag.match(/\bheight\s*=\s*["']?(\d+)/i) || [])[1] || "";
      if (!isContentImage(src, width, height)) return;
      const alt = (tag.match(/\balt\s*=\s*["']([^"']*)["']/i) || [])[1] || "";
      found = { src, alt };
      return;
    }
    for (const c of node.children || []) visit(c);
  };
  visit(start);
  return found;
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

// 正文末尾常见的推荐/导航/版权等区块标题：命中后连同其后的列表一起截断
const TAIL_SECTION_HEADING = /^(?:#{1,6}\s*)?(?:相关阅读|相关文章|相关推荐|推荐阅读|延伸阅读|往期推荐|往期回顾|往年回顾|历史文章|更多文章|更多内容|推荐内容|猜你喜欢|热门推荐|热门文章|最新文章|上一篇|下一篇|版权声明|免责声明|版权信息|本文链接|原文链接|永久链接|分享到|分享至|扫码关注|关注我们|返回顶部|标签|文章标签)(?:[\s:：].*)?$/i;

// 末尾常见的按钮、导航、版权、二维码等噪音行
const TAIL_NOISE_LINE = /^(?:#{1,6}\s*)?(?:复制代码|复制|拷贝|Copy code|Copy|全屏|展开|折叠|收起|显示全部|查看源码|返回顶部|阅读原文|分享到|分享至|扫码关注|长按识别二维码|关注我们|版权声明|免责声明|版权信息|本文链接|原文链接|永久链接|转载请注明|本文来自|本文首发|本文转自|文章转自|上一篇|下一篇)(?:[\s:：].*)?$/i;

function tailPlainText(line) {
  const t = line.trim().replace(/^>+\s*/, "");
  const linkOnly = t.match(/^\[([^\]]+)\]\([^)]+\)$/);
  return (linkOnly ? linkOnly[1] : t)
    .replace(/^[←→⇐⇒↑⇧\s]+|[←→⇐⇒↑⇧\s]+$/g, "")
    .trim();
}

function isTailNoiseLine(line) {
  const t = line.trim();
  if (!t) return true;
  const plain = tailPlainText(t);
  if (!plain) return true;
  if (TAIL_SECTION_HEADING.test(plain) || TAIL_NOISE_LINE.test(plain)) return true;
  if (/^[-*_]{3,}$/.test(plain)) return true;
  if (/^\d*[（(]?(?:全文完|全文结束|完)[）)]?$/.test(plain)) return true;
  if (/^本文(?:共|约)?\s*\d+\s*(?:字|分钟)/.test(plain)) return true;
  if (/^(?:本文来自|本文首发|本文转自|文章转自|本文由|转载请注明|版权归|如有侵权|如需转载请)/.test(plain)) return true;
  if (/^(?:扫描?二维码|长按(?:识别)?二维码|微信扫一扫|关注(?:微信)?公众号|点击关注|点击在看|点个?赞|分享给朋友)/.test(plain)) return true;
  if (/^(?:点击)?(?:阅读原文|关注我们|返回顶部)/.test(plain)) return true;
  // 客户端 / 公众号推广、点赞充电等站点 UI 片段
  if (/^(?:下载|打开|安装|关注|扫描|长按).{0,20}(?:客户端|APP|App|app|公众号|小程序|微博|视频号)/.test(plain)) return true;
  if (/\d+\s*(?:位|人)\s*(?:派友|读者|用户|网友|朋友)?\s*已?\s*(?:充电|点赞|收藏|订阅|关注|购买|看过|阅读|评论)/.test(plain)) return true;
  if (/^(?:已|有)?\s*\d+\s*(?:人|位)?\s*(?:点赞|充电|收藏|评论|读过|阅读)/.test(plain)) return true;
  // 作者/编辑/责编等署名行（短行）
  if (plain.length <= 20 && /(?:作者|编辑|译者|责编|审校|校对|编审)$/.test(plain)) return true;
  // 引用块形式的推广语（客户端 / 公众号 / 正版软件等）
  if (/^>/.test(t) && /(客户端|公众号|微信|微博|APP|App|小程序|正版软件|为你呈现|为你推荐|扫码|关注)/.test(plain)) return true;
  if (/^(?:点赞|收藏|在看|转发|分享|打赏)(?:[、,，\s].*)?$/.test(plain)) return true;
  if (/^(?:欢迎|喜欢|觉得|码字不易|整理不易|创作不易)/.test(plain) && /(?:点赞|收藏|在看|转发|分享|关注|打赏)/.test(plain)) return true;
  if (!/[\w\u4e00-\u9fa5]/.test(plain)) return true;
  return false;
}

// 采集结果只保留正文：截掉末尾的“相关阅读 / 上一篇 / 版权声明”等整块尾巴，再清理尾行。
function stripTailNoise(md) {
  const lines = md.split("\n");
  // 找到最后一个“相关阅读 / 往年回顾 / 上一篇 / 版权声明”等尾巴区块标题，从那里整块截断
  let cut = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const t = lines[i].trim();
    if (!t) continue;
    if (TAIL_SECTION_HEADING.test(tailPlainText(t)) && i >= 2) {
      cut = i;
      break;
    }
  }
  if (cut >= 0) lines.length = cut;
  while (lines.length > 0 && isTailNoiseLine(lines[lines.length - 1])) {
    lines.pop();
  }
  return lines.join("\n");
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
  // 去掉页面里未渲染的模板变量（如 Vue 的 {{ tags.important.name }}）
  s = s.replace(/\{\{[\s\S]*?\}\}/g, " ");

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
    const lv = Math.min(6, Math.max(2, parseInt(level, 10))); // 页面 h1 交给标题字段，正文标题从 h2 开始，h3/h4 保持原层级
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

  // 单独成行的代码语言名（如 shell、bash、json、yaml、powershell、cmd 等）
  const LANG_LINE = /^(shell|bash|sh|zsh|fish|powershell|pwsh|cmd|batch|json|jsonc|json5|yaml|yml|toml|ini|conf|config|javascript|typescript|js|ts|jsx|tsx|python|py|java|c|cpp|c\+\+|c#|csharp|go|rust|php|ruby|swift|kotlin|sql|html|xml|css|scss|sass|less|markdown|md|dockerfile|docker|makefile|text|txt|plaintext|plain|console|terminal)$/i;
  // 常见“复制代码/全屏/展开/折叠/查看源码”按钮文字
  const BUTTON_LINE = /^(复制代码|复制|拷贝|全屏|展开|折叠|收起|显示全部|查看源码|Copy code|Copy|Expand|Collapse|Show more|Read more|Toggle( .*)?)$/i;
  // 进度/时长/字数/发布时间信息行
  const META_LINE = /^(阅读|预计阅读|字数|发布时间|发布于|更新于|更新日期|最后更新|编辑于|创建于|作者|来源|阅读量|点赞|收藏|分享|关注|扫码|本文链接|永久链接|原文链接)\s*[:：]?\s*\S*\s*$/;

  s = s.split("\n").filter(line => {
    const t = line.trim();
    if (!t) return true;
    if (/^[-*_]{2,}$/.test(t)) return false;
    if (/^[\w./-]+\.(js|ts|tsx|jsx|json|md|sh|bash|yaml|yml|toml|css|html|txt|env)$/i.test(t)) return false;
    if (LANG_LINE.test(t)) return false;
    if (BUTTON_LINE.test(t)) return false;
    if (META_LINE.test(t)) return false;
    // 只有标点/符号的行
    if (!/[\w\u4e00-\u9fa5]/.test(t)) return false;
    // 残留的模板/指令片段行（如 prices.total_discount_price">、0 && !is_mobile">、@click="..."）
    if (/[\w.$]+\s*["']?>\s*$/.test(t) && t.length <= 80 && !/[\u4e00-\u9fa5]/.test(t)) return false;
    if (/(?:^|\s)(?:v-if|v-for|v-show|v-html|v-model|@click|:class|v-price)\b/.test(t) && t.length <= 160) return false;
    if (/^[\w.$]+\s*(?:===|==|&&|\|\||>=?|<=?)\s*[\w.$'"!\s]+$/.test(t) && t.length <= 80) return false;
    // 客户端/公众号推广、点赞充电、作者署名等站点 UI 行（正文中间出现也去掉）；
    // 但“相关阅读/往年回顾”等尾巴区块标题保留，交给 stripTailNoise 从该标题处整块截断
    if (isTailNoiseLine(t) && !TAIL_SECTION_HEADING.test(tailPlainText(t))) return false;
    return true;
  }).join("\n");

  // 去掉正文开头孤立的短行（例如作者昵称/个性签名），从第一个标题/图片/长段落开始保留
  const headLines = s.split("\n");
  let headIdx = 0;
  while (headIdx < headLines.length) {
    const t = headLines[headIdx].trim();
    if (!t) { headIdx += 1; continue; }
    if (/^(?:#|!|>|[-*+]\s|\d+[.)]\s)/.test(t)) break;
    if (t.length > 32) break;
    if (/[。！？.!?…]["”』」）)]?$/.test(t)) break;
    headIdx += 1;
  }
  if (headIdx > 0) s = headLines.slice(headIdx).join("\n");
  s = stripTailNoise(s);

  // 去除整篇里反复出现的重复行（例如站点在正文里重复插入的作者卡片/推广语）
  const seenLines = new Set();
  s = s.split("\n").filter(line => {
    const t = line.trim();
    if (!t) return true;
    if (t.length < 4) return true;
    if (seenLines.has(t)) return false;
    seenLines.add(t);
    return true;
  }).join("\n");

  s = s.replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

// ---- 采集图片转存到自己的 R2：下载原站图片 → 写入 R2 → 把正文里的原图链接替换成自己的 R2 域名 ----
const IMG_EXT_BY_TYPE = {
  "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp",
  "image/gif": "gif", "image/avif": "avif", "image/bmp": "bmp", "image/svg+xml": "svg",
};

function guessImageExt(contentType, url) {
  const ct = String(contentType || "").toLowerCase().split(";")[0].trim();
  if (IMG_EXT_BY_TYPE[ct]) return IMG_EXT_BY_TYPE[ct];
  try {
    const m = new URL(url).pathname.match(/\.(jpe?g|png|webp|gif|avif|bmp|svg)$/i);
    if (m) return m[1].toLowerCase().replace("jpeg", "jpg");
  } catch (e) {}
  return "jpg";
}

async function fetchImageBuffer(url, referer) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": UA,
        "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        "Referer": referer || url,
      },
      redirect: "follow",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (ct && !ct.startsWith("image/") && !ct.startsWith("application/octet-stream")) return null;
    const len = parseInt(res.headers.get("content-length") || "0", 10);
    if (len && len > 10 * 1024 * 1024) return null;
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength === 0 || buf.byteLength > 10 * 1024 * 1024) return null;
    return { buf, contentType: ct && ct.startsWith("image/") ? ct.split(";")[0].trim() : "image/jpeg" };
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function rehostImagesToR2(env, request, articleUrl, content, images, cover) {
  const bucket = getBucket(env);
  const unique = [];
  const seen = new Set();
  for (const u of [...(images || []), ...(cover ? [cover] : [])]) {
    if (u && /^https?:\/\//i.test(u) && !seen.has(u)) { seen.add(u); unique.push(u); }
  }
  const total = unique.length;
  if (!bucket) {
    return { content, images, cover, images_rehosted: 0, images_total: total, r2_available: false };
  }
  if (total === 0) {
    return { content, images, cover, images_rehosted: 0, images_total: 0, r2_available: true };
  }

  // R2 公网访问域名：优先后台配置的 site_r2_domain，其次环境变量，最后用当前站点域名兜底
  let r2Domain = "";
  try {
    if (env.DB) {
      const row = await env.DB.prepare("SELECT value FROM config WHERE key = 'site_r2_domain'").first();
      if (row && row.value) r2Domain = String(row.value).trim();
    }
  } catch (e) {}
  if (!r2Domain && env.R2_CUSTOM_DOMAIN) r2Domain = `https://${env.R2_CUSTOM_DOMAIN}`;
  if (!r2Domain) r2Domain = new URL(request.url).origin;
  if (!/^https?:\/\//i.test(r2Domain)) r2Domain = `https://${r2Domain}`;
  r2Domain = r2Domain.replace(/\/+$/, "");

  const map = new Map();
  let rehosted = 0;
  const stamp = Date.now();
  const targets = unique.slice(0, 60);
  const batchSize = 8;
  for (let i = 0; i < targets.length; i += batchSize) {
    const batch = targets.slice(i, i + batchSize);
    await Promise.all(batch.map(async (imgUrl, j) => {
      const got = await fetchImageBuffer(imgUrl, articleUrl);
      if (!got) return;
      try {
        const ext = guessImageExt(got.contentType, imgUrl);
        const key = `img-${stamp}-${i + j}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        await bucket.put(key, got.buf, { httpMetadata: { contentType: got.contentType } });
        map.set(imgUrl, `${r2Domain}/${key}`);
        rehosted += 1;
      } catch (e) {}
    }));
  }

  if (map.size > 0) {
    for (const [oldUrl, newUrl] of map.entries()) {
      content = content.split(oldUrl).join(newUrl);
      const decodedOld = oldUrl.replace(/&amp;/g, "&");
      if (decodedOld !== oldUrl) content = content.split(decodedOld).join(newUrl);
    }
    images = (images || []).map(u => map.get(u) || u);
    if (cover) cover = map.get(cover) || cover;
  }
  return { content, images, cover, images_rehosted: rehosted, images_total: total, r2_available: true };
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
    // 安全限制：禁止抓取本机 / 内网 / 云元数据等内网地址
    let parsedUrl;
    try { parsedUrl = new URL(url); } catch (e) { return new Response("网址格式不正确", { status: 400 }); }
    const host = parsedUrl.hostname.toLowerCase();
    if (host === "localhost" || host === "0.0.0.0" || host === "::1" || host.endsWith(".local") || host.endsWith(".internal") ||
        /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) || /^\[?::1\]?$/.test(host)) {
      return new Response("不支持抓取内网或本机地址", { status: 400 });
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
    const siteName = decodeEntities(
      (html.match(/<meta[^>]+property\s*=\s*["']og:site_name["'][^>]*content\s*=\s*["']([^"']+)["']/i) || [])[1] || ""
    ).replace(/\s+/g, " ").trim();
    if (siteName) {
      const escaped = siteName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      title = title.replace(new RegExp(`\\s*[-_|–—|·]\\s*${escaped}$`), "").trim();
    }
    // 去掉标题里常见的“- 博客 / - 官网 / - 首页”等后缀
    title = title.replace(/\s*[-_|–—]\s*(首页|官网|博客|网站|Home|Blog|Official Site)\s*$/iu, "").trim();
    // 去掉标题末尾的站点名（如 “ | 卓创源码网”“ - 少数派”）
    title = title.replace(/\s*[|｜–—-]\s*[^|｜–—-]{1,30}(?:网|站|博客|官网|首页|平台|文档|社区|论坛)\s*$/u, "").trim();

    const pageRoot = parseDom(html);
    const mainNode = pickMainNode(pageRoot);
    let images = [];
    let content = mainNode
      ? htmlToMarkdown(serializeClean(mainNode), url, images)
      : "";
    if (content.length < 60) {
      // 备用：整页去噪后再试一次
      const bodyNode = findFirst(pageRoot, "body") || pageRoot;
      content = htmlToMarkdown(serializeClean(bodyNode), url, images);
    }
    if (!title) title = content.replace(/[#>*`\-\!\[\]()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);

    // 正文容器里没有图片时，只取页面主图（例如商品主图/唯一一张图），避免把轮播图库全部抓进来
    if (images.length === 0) {
      const primary = pickMainPageImage(html, url);
      if (primary) {
        const alt = (primary.alt || title || "").replace(/[\[\]]/g, "").trim();
        content = `![${alt}](${primary.src})\n\n${content}`;
        images.push(primary.src);
      }
    }

    // 把正文图片下载并转存到自己的 R2，再把正文中的图片链接替换成自己的 R2 地址
    let cover = images[0] || "";
    let rehost = { content, images, cover, images_rehosted: 0, images_total: 0, r2_available: !!getBucket(env) };
    try {
      rehost = await rehostImagesToR2(env, request, url, content, images, cover);
      content = rehost.content;
      images = rehost.images;
      cover = rehost.cover;
    } catch (e) {}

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
      cover,
      length: plain.length,
      images_rehosted: rehost.images_rehosted,
      images_total: rehost.images_total,
      r2_available: rehost.r2_available,
    }), { headers: { "Content-Type": "application/json" } });
  } catch (err) {
    return new Response("采集失败：" + err.message, { status: 500 });
  }
}
