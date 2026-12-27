// 说明：本接口是早期“提交到 GitHub 仓库”发布方案的遗留实现，当前 admin.html 的“直接发布”
// 按钮已经改为调用 ./api/posts（直接写 D1 + R2），不再调用本接口；为避免遗留接口的鉴权方式
// 与其余后台接口（posts.js / config.js / delete.js / upload.js / orders.js 均使用下方同款
// verifyPassword，优先读取 D1 中管理员后台修改过的密码，其次才回退到环境变量）不一致，
// 这里同步改为调用同一套校验逻辑，避免管理员在后台修改密码后，本接口仍然只认旧的环境变量密码。
async function verifyPassword(password, env) {
  try {
    const row = await env.DB.prepare("SELECT value FROM config WHERE key = 'admin_password'").first();
    if (row && row.value) return password === row.value;
  } catch (e) {}
  return password === env.ADMIN_PASSWORD;
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const authHeader = request.headers.get("Authorization");

  if (!(await verifyPassword(authHeader, env))) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    const { title, id, content, date, summary } = await request.json();
    const token = env.GITHUB_TOKEN;
    const repoOwner = env.REPO_OWNER;
    const repoName = env.REPO_NAME;

    // 1. 提交 Markdown 教程内容
    const mdUrl = `https://api.github.com/repos/${repoOwner}/${repoName}/contents/posts/${id}.md`;
    let mdSha = "";
    
    // 检查文件是否已存在以获取 sha
    const mdCheck = await fetch(mdUrl, { headers: { "Authorization": `token ${token}`, "User-Agent": "CF-Pages" } });
    if (mdCheck.ok) {
      const data = await mdCheck.json();
      mdSha = data.sha;
    }

    const commitMd = await fetch(mdUrl, {
      method: "PUT",
      headers: { "Authorization": `token ${token}`, "Content-Type": "application/json", "User-Agent": "CF-Pages" },
      body: JSON.stringify({
        message: `Publish post: ${title}`,
        content: btoa(unescape(encodeURIComponent(content))),
        sha: mdSha || undefined
      })
    });

    if (!commitMd.ok) {
      return new Response("提交 Markdown 失败", { status: 500 });
    }

    // 2. 读取、更新并提交 posts-list.json
    const jsonUrl = `https://api.github.com/repos/${repoOwner}/${repoName}/contents/posts-list.json`;
    let jsonSha = "";
    let postsList = [];

    const jsonCheck = await fetch(jsonUrl, { headers: { "Authorization": `token ${token}`, "User-Agent": "CF-Pages" } });
    if (jsonCheck.ok) {
      const data = await jsonCheck.json();
      jsonSha = data.sha;
      // 解码原 json
      const decodedJson = decodeURIComponent(escape(atob(data.content)));
      postsList = JSON.parse(decodedJson);
    }

    // 移除旧的同名记录（更新时），并追加新记录到最前面
    postsList = postsList.filter(p => p.id !== id);
    postsList.unshift({ id, title, date, summary });

    const commitJson = await fetch(jsonUrl, {
      method: "PUT",
      headers: { "Authorization": `token ${token}`, "Content-Type": "application/json", "User-Agent": "CF-Pages" },
      body: JSON.stringify({
        message: `Update posts-list.json for: ${title}`,
        content: btoa(unescape(encodeURIComponent(JSON.stringify(postsList, null, 2)))),
        sha: jsonSha || undefined
      })
    });

    if (!commitJson.ok) {
      return new Response("更新 posts-list.json 失败", { status: 500 });
    }

    return new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });

  } catch (err) {
    return new Response(err.message, { status: 500 });
  }
}
