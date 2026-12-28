// 后台鉴权公共函数：优先比对 D1 config.admin_password，其次回退到环境变量 ADMIN_PASSWORD。
// 前端 admin.html 发送 Authorization 时会把密码做 encodeURIComponent 编码（避免密码含中文等
// 非 ISO-8859-1 字符时浏览器 fetch 直接抛 "Failed to fetch"），这里同时兼容编码前后两种形式。
export function passwordMatches(provided, expected) {
  if (!provided || !expected) return false;
  if (provided === expected) return true;
  try {
    return decodeURIComponent(provided) === expected;
  } catch (e) {
    return false;
  }
}

export async function verifyPassword(password, env) {
  if (!password) return false;
  try {
    const row = await env.DB.prepare("SELECT value FROM config WHERE key = 'admin_password'").first();
    if (row && row.value) return passwordMatches(password, row.value);
  } catch (e) {}
  return passwordMatches(password, env.ADMIN_PASSWORD);
}
