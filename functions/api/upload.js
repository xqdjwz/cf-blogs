// 图片上传接口：POST /api/upload
//
// ⚠️ Edge runtime 限制说明：
// Cloudflare Pages Functions 运行在 edge runtime（基于 V8 isolate），没有 node-canvas、sharp
// 等依赖原生二进制/系统调用的像素级图像处理库，因此本文件无法在服务端直接对上传的图片做
// 压缩或叠加文字水印（这类操作需要真正解码像素矩阵再编码回去，仅靠 Web 标准 API 做不到）。
//
// 变通方案（已在 admin.html 中实现）：
// - 图片压缩（质量 / 最大宽度）与文字水印的实际合成工作，改为在管理员的浏览器端用 <canvas> 完成：
//   admin.html 的 processImageBeforeUpload() 会读取后台「站点全局配置」里保存的
//   compress_quality / compress_max_width / watermark_* 等参数，在本地把图片绘制到 canvas 上
//   （缩放 + 叠加水印文字），导出为压缩后的 Blob，再调用本接口上传。
// - 本文件只负责把收到的文件原样写入 R2，不做任何二次处理；服务端能稳定支持的只有"透传存储"。
import { verifyPassword } from "./_auth.js";
import { ensureSchema, getBucket } from "./_db.js";

export async function onRequestPost(context) {
  const { request, env } = context;
  const authHeader = request.headers.get("Authorization");

  if (!(await verifyPassword(authHeader, env))) {
    return new Response("Unauthorized", { status: 401 });
  }

  try {
    await ensureSchema(env);
    const formData = await request.formData();
    const file = formData.get('image');
    if (!file) return new Response('No file', { status: 400 });

    const bucket = getBucket(env);
    if (!bucket) {
      return new Response("未检测到 R2 存储桶绑定：请在 Cloudflare Pages 项目 Settings → Bindings 中添加 R2 bucket binding，变量名填 MY_BUCKET，并重新部署后再上传图片。", { status: 500 });
    }

    const fileExtension = file.name.split('.').pop();
    const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}.${fileExtension}`;

    // 将图片流写入 R2 存储桶
    await bucket.put(fileName, file.stream(), {
      httpMetadata: { contentType: file.type }
    });

    // 1. 优先：从 D1 数据库中动态获取配置好的 R2 域名
    let r2Domain = "";
    try {
      const row = await env.DB.prepare("SELECT value FROM config WHERE key = 'site_r2_domain'").first();
      if (row && row.value) {
        r2Domain = row.value.trim();
      }
    } catch (dbErr) {
      // 数据库读取异常时保持为空，走下方的备用逻辑
    }

    // 2. 备选：如果 D1 中未读取到，则读取旧的 Cloudflare 环境变量
    if (!r2Domain && env.R2_CUSTOM_DOMAIN) {
      r2Domain = `https://${env.R2_CUSTOM_DOMAIN}`;
    }

    // 3. 兜底：如果都为空，则以当前 Pages 的域名作为备用地址
    if (!r2Domain) {
      const urlObj = new URL(request.url);
      r2Domain = urlObj.origin;
    }

    // 4. 安全格式化：确保域名协议完整，且末尾不带多余的斜杠 "/"
    if (r2Domain.endsWith('/')) {
      r2Domain = r2Domain.slice(0, -1);
    }
    if (!r2Domain.startsWith('http://') && !r2Domain.startsWith('https://')) {
      r2Domain = `https://${r2Domain}`;
    }

    // 5. 拼接最终图片公网访问 URL
    const finalUrl = `${r2Domain}/${fileName}`;

    return new Response(JSON.stringify({ url: finalUrl }), {
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err) {
    let dbg = "";
    try {
      const keys = Object.keys(env || {});
      const desc = keys.map(k => {
        const v = env[k];
        const t = v === null ? "null" : typeof v;
        const props = (v && (t === "object" || t === "function")) ? ["put","get","delete","list","head","prepare","fetch","createMultipartUpload"].filter(m => typeof v[m] === "function").join("/") : "";
        return `${k}:${t}${props ? "[" + props + "]" : ""}`;
      }).join(", ");
      dbg = ` | env: ${desc}`;
    } catch (e) {}
    return new Response(err.message + dbg, { status: 500 });
  }
}
