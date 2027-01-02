<div align="center">

<img src="./assets/avatar.png" width="120" alt="Eyes Blog" />

# Eyes Blog

无需服务器搭建部署个人博客系统 · 基于 **Cloudflare Pages + D1 + R2** 的轻量个人博客 · 零服务器 · 免费额度即可跑

[![Stars](https://img.shields.io/github/stars/xqdjwz/eyes-blog?style=flat-square&logo=github&label=Stars)](https://github.com/xqdjwz/eyes-blog/stargazers)
[![License](https://img.shields.io/badge/license-GPL--3.0-blue?style=flat-square)](./LICENSE)
[![Cloudflare Pages](https://img.shields.io/badge/Cloudflare-Pages-f38020?style=flat-square&logo=cloudflare&logoColor=white)](https://pages.cloudflare.com/)
[![D1](https://img.shields.io/badge/数据库-D1-2f6f9f?style=flat-square)](https://developers.cloudflare.com/d1/)
[![R2](https://img.shields.io/badge/对象存储-R2-00a8a8?style=flat-square)](https://developers.cloudflare.com/r2/)
[![Version](https://img.shields.io/badge/版本-v1.0-4c6ef5?style=flat-square)](#)

**一个仓库同时搞定前台展示 + 后台管理 + 付费文章 + 订单统计**

[🚀 快速部署](#-快速部署3-步上线) · [✨ 功能特性](#-功能特性) · [❓ 常见问题](#-常见问题) · [English Guide](./docs/DEPLOY.en.md) · [📄 更新记录](./docs/CHANGELOG.md)

</div>

---

## 🖼️ 效果预览

<p align="center">
  <img src="./assets/preview-home.png" alt="Eyes Blog 前台首页预览" />
</p>

<p align="center">
  <img src="./assets/preview-admin.png" alt="Eyes Blog 后台管理仪表盘预览" />
</p>

---

## 🚀 快速部署（3 步上线）

> 不用装软件、不用命令行，**Fork 仓库 + Cloudflare 绑定两个资源**就能跑起来。数据库表会自动创建，**不需要手动执行 SQL**。

### 第 1 步：Fork 仓库

点击本页面右上角 **Fork**，把仓库复制到你的 GitHub 账号。

### 第 2 步：在 Cloudflare 创建资源

1. 登录 [Cloudflare 控制台](https://dash.cloudflare.com/) → **存储与数据库 → D1** → 创建数据库（例如 `blog-db`）。
2. **存储与数据库 → R2** → 创建存储桶（例如 `blog-images`），用来存放文章图片。
   - 可选：在 R2 桶的 **Settings → Custom Domains** 绑定一个自定义域名（例如 `https://images.example.com`），图片访问更快。

### 第 3 步：创建 Pages 项目并部署

1. Cloudflare 控制台 → **Workers & Pages** → **创建 → Pages → 连接到 Git**，选择你刚 Fork 的仓库。
2. 构建命令、输出目录**全部留空**，直接 **Save and Deploy**。
3. 部署完成后进入项目 **Settings**：
   - **Bindings → D1 database**：变量名填 `DB`，选择刚创建的 `blog-db`。
   - **Bindings → R2 bucket**：变量名推荐填 `MY_BUCKET`，选择 `blog-images`（变量名写成 `blog-images` 等其他名称也能自动识别）。
   - **Environment variables**：添加 `ADMIN_PASSWORD`，值填你的后台管理密码（必填，例如 `admin123456`）。
4. 回到 **Deployments**，对最新一次部署点 **Retry deployment**，让上面的绑定和环境变量生效。

### 完成 🎉

- 前台首页：`https://你的项目.pages.dev/`
- 后台管理：`https://你的项目.pages.dev/admin.html`（用 `ADMIN_PASSWORD` 登录）
- 登录后台后，到「**站点全局配置**」修改网站标题、副标题、大系列、子分类、R2 图片域名（绑定 R2 自定义域名后填进去）、页脚版权等，保存后瞬间生效。
- 可选：在 Pages 项目 **Custom domains** 绑定自己的域名。

---

## ✨ 功能特性

- 📥 **文章采集**：粘贴任意文章网址，自动提取标题、纯文本正文与正文图片（DOM 解析定位正文，剔除代码块、广告、导航、评论、Vue 模板残留、末尾相关推荐/版权/二维码等尾巴；正文无图时只保留页面一张主图），并把图片自动转存到自己的 R2、替换为自有域名链接；可再编辑后发布，新文章自动使用纯数字 ID（`#/post/3` 等）
- 🔄 **博客迁移**：支持上传 WordPress 导出 XML（WXR）或 Typecho 数据库备份（.sql）批量导入文章（纯数字 ID、自动跳过重复标题）
- 🖼️ **首页轮播图**：后台可开启并配置多张轮播（只展示图片，不显示标题和网址；配置跳转链接后点击图片即可跳转）
- 📝 **Vditor 所见即所得编辑器**：Markdown 写作，粘贴/拖拽图片自动上传 R2；支持一键插入资源下载卡片、YouTube 视频与哔哩哔哩视频
- 🗂️ **父分类导航**：桌面端显示在导航栏，手机端左上角显示博客名称、右上角汉堡菜单收纳分类；首页顺序为 轮播图 → 文章检索 → 文章列表
- 🌙 **日/夜模式**、响应式布局，手机端同样好用
- 💰 **付费文章**：正文中插入 `<!--paywall-->` 作为试读分界；支持支付宝当面付 / 易支付（支付宝、微信独立开关）/ HashPay / Stripe，可自定义前台支付按钮名称
- ⏱️ **支付订单 5 分钟倒计时自动失效**、同一 IP 防重复下单、订单管理（订单号、IP 地址、搜索、一键清理、人工标记已支付）
- 📊 **后台仪表盘统计**：文章数、阅读量、订单与收入、近 7 天收入、近 30 天全站浏览量/金额折线图、访问来源统计（国家/地区、渠道、设备、系统、浏览器、页面）、阅读排行与最近订单
- 💾 **数据备份与恢复**：一键下载 JSON 备份，也可上传备份恢复配置、文章正文与订单
- 🔍 **全文搜索**、热门文章、置顶、文章标签、上一篇/下一篇导航
- 🗺️ **动态站点地图**：`/sitemap.xml`、`/robots.txt` 与 `sitemap.html`
- 🖼️ **站点图标自定义**：后台「站点全局配置」可上传或粘贴图片链接设置站点 Logo / favicon，前台导航、后台头像与浏览器标签页图标同步更新
- 📢 **首页弹窗通知**、隐私政策、免责声明页面
- 🔒 **免迁移 SQL**：首次访问自动创建并补齐 D1 表结构，忘记绑定 R2 也能发布文章（正文存 D1）

---

## ❓ 常见问题

**Q：没有绑定 R2 存储桶能正常用吗？**
A：可以。没有 R2 绑定时，文章正文会自动保存到 D1 的 `content_md` 字段，发布文章、前台阅读都正常；只有图片上传和采集图片转存需要绑定 R2（变量名推荐 `MY_BUCKET`，写成 `blog-images` 等其他名称也能自动识别）。

**Q：忘记后台密码怎么办？**
A：在 Pages 项目 Settings → Environment variables 修改 `ADMIN_PASSWORD` 后重新部署；如果之前在后台改过密码，可到 D1 控制台删除 `config` 表中的 `admin_password` 记录，即回退为环境变量密码。

**Q：站点地图 `/sitemap.xml` 打不开？**
A：确认已重新部署最新代码，它由 `functions/_middleware.js` 按路径分发。如果域名开启了 Cloudflare 托管 robots.txt，`/robots.txt` 会由 Cloudflare 优先返回。

**Q：易支付怎么配置？**
A：后台「支付设置 → 易支付」填接口地址、PID、密钥，勾选启用以及要开启的支付宝/微信支付，保存即可。异步通知地址会自动使用 `你的域名/api/pay-epay-notify`。

**Q：文章 ID 可以用中文吗？**
A：后台新建文章时，如果 ID 为空或包含中文/非法字符，会自动生成合法且不重复的 ID，无需手动处理。

**Q：部署后前台显示旧域名或没有数据？**
A：站点标题、版权、分类等都在后台「站点全局配置」里在线修改；确认已执行上面的第 4 步 Retry deployment 让 D1 绑定生效。

---

## 📄 文档

- [完整更新记录 / 历史部署说明](./docs/CHANGELOG.md)
- [English Deployment Guide](./docs/DEPLOY.en.md)

## 📜 License

[GPL-3.0](./LICENSE)

---

⭐ 如果这个项目帮到你，点个 **Star** 支持一下，方便以后找到。
