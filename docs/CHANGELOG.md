

## 🛠️ 第一阶段：一键获取项目代码

1. 登录您的 [GitHub 账号](https://github.com/)。
2. 浏览器打开开源仓库地址：[github.com/6106757-lab/blogs](https://github.com/6106757-lab/blogs)。
3. 点击页面右上角的 **Fork** 按钮。
4. 保持默认命名，直接点击 **Create fork**。
   *这会瞬间将整个博客系统的完整代码复制到您的个人仓库中。*

---

## 💾 第二阶段：配置 Cloudflare D1 数据库

D1 是 Cloudflare 提供的关系型 SQL 数据库。我们用它来存放文章分类索引、阅读量和站点全局配置。

1. 登录 [Cloudflare 控制台](https://dash.cloudflare.com/)。
2. 点击左侧菜单 **存储与数据库** -> 选择 **D1**。
3. 点击 **Create database** -> 选择 **Dashboard** 方式。
4. 数据库命名为：**`blog-db`**，点击 **Create**。
5. 进入刚刚创建的 `blog-db` -> 点击 **Console（控制台）** 选项卡。
6. 在输入框中**分步、单句执行**以下三段 SQL 初始化命令（每粘贴完一条，点击一次 Execute 执行）：

**第一步（创建文章表）：**
```sql
CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    summary TEXT,
    date TEXT NOT NULL,
    category TEXT DEFAULT '未分类',
    cover TEXT DEFAULT '',
    series TEXT DEFAULT '默认系列',
    layout_mode TEXT DEFAULT 'standard',
    status TEXT DEFAULT 'publish',
    weight INTEGER DEFAULT 0,
    views INTEGER DEFAULT 0
);
```

**第二步（创建全局系统配置表）：**
```sql
CREATE TABLE IF NOT EXISTS config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
```

**第三步（一键初始化站点默认配置数据）：**
> ⚠️ **重要提示**：请将下面最后一行代码中的 `https://blogsr2.xqdj.qzz.io` 替换为您在第三阶段中准备绑定的 **R2 自定义二级域名**（需带上 `https://` 协议头，结尾不带斜杠）如果此时你还没创建R2储存桶你可以先不发送最后一段代码，等后面单独执行一次即可。
以下是数据库初始值，你可以根据自己的情况修改。分别是 默认密码 默认网站名称 默认网站二级介绍 默认标签 默认系列分组 默认外链 
```sql
INSERT OR IGNORE INTO config (key, value) VALUES ('admin_password', 'admin123');
INSERT OR IGNORE INTO config (key, value) VALUES ('site_title', '无服务器数字花园');
INSERT OR IGNORE INTO config (key, value) VALUES ('site_subtitle', '动态闭环系统，基于 Cloudflare Pages + R2 + D1 强力驱动。');
INSERT OR IGNORE INTO config (key, value) VALUES ('site_categories', '["技术","教程","随笔","思考"]');
INSERT OR IGNORE INTO config (key, value) VALUES ('site_series', '["科学上网","谷歌系列","NAS系列"]');
INSERT OR IGNORE INTO config (key, value) VALUES ('site_nav_links', '[{"name": "订阅转换", "url": "https://sub.blogs.xqdj.qzz.io"}, {"name": "IP查询", "url": "https://ip.blogs.xqdj.qzz.io"}, {"name": "It-Tools工具箱", "url": "https://it.blogs.xqdj.qzz.io"}]');
INSERT OR IGNORE INTO config (key, value) VALUES ('site_layout_mode', 'standard');
INSERT OR IGNORE INTO config (key, value) VALUES ('site_popular_limit', '5');
INSERT OR IGNORE INTO config (key, value) VALUES ('site_r2_domain', 'https://blogsr2.xqdj.qzz.io');
```

---

## 📦 第三阶段：配置 Cloudflare R2 存储桶

R2 用于存储文章的 `.md` 源码文件和所有的教程插图，每月享有 **10 GB 完全免费**的读取和存储空间。

1. 登录 Cloudflare 控制台 -> 点击左侧菜单 **存储与数据库** -> 选择 **R2**。
2. 点击 **Create bucket**，命名为 **`blog-images`**，点击创建。
3. 进入该存储桶 -> 选择 **Settings（设置）** 选项卡。
4. **绑定自定义域名**：
   在 **Custom Domains** 下，点击 **Connect Domain**，绑定您的专属二级域名（例如：`blogsr2.xqdj.qzz.io`），作为您的 R2 高速资源及图床链接。
5. **配置跨域 CORS 策略**：
   在 **CORS Policy** 区域，点击 **Add CORS policy**，粘贴以下规则并点击 **Save**：
> ⚠️ **重要提示**：请将下面代码中的 `blogs.xqdj.qzz.io` 替换为您绑定的 **自定义域名**，请注意是博客访问的域名，不是R2储存库绑定的二级域名。
   ```json
   [
     {
       "AllowedOrigins": [
         "https://blogs.xqdj.qzz.io",
         "http://blogs.xqdj.qzz.io",
         "https://*.pages.dev"
       ],
       "AllowedMethods": [
         "GET",
         "HEAD"
       ],
       "AllowedHeaders": [
         "*"
       ],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

---

## 🌐 第四阶段：一键关联 Pages 部署

1. 在 Cloudflare 控制台点击左侧菜单 **Workers & Pages** -> 点击 **想要部署 Pages？开始使用** 按钮。
2. ⚠️ **特别注意**：进入创建页面后，**必须点击 Pages 选项卡，不要在当前页就进行连接githut**（请勿选择 Workers 选项卡直接部署），然后点击 **Connect to Git** 关联您的 GitHub 账户。
3. 在仓库列表中，选择您刚刚 Fork 出来的 **`blogs`** 仓库，点击 **Begin setup**。
4. 在构建配置页面中，框架、命令、输出目录等所有参数**全部保留为空**，直接点击 **Save and Deploy** 部署。

### 1. 绑定 D1 与 R2 资源

部署完成后，点击顶部的 **Settings（设置）** 选项卡 -> 选择左侧的 **Functions（函数）**：

* **绑定 D1 数据库**：
  在 **D1 database bindings** 区域，点击 **Add binding**。
  * 变量名称（Variable name）填入：`DB`
  * D1 database 下拉选择：`blog-db`
* **绑定 R2 存储桶**：
  在 **R2 bucket bindings** 区域，点击 **Add binding**。
  * 变量名称（Variable name）填入：`MY_BUCKET`
  * R2 bucket 下拉选择：`blog-images`

### 2. 配置备用环境变量

由于我们已经实现了系统设置的 D1 数据库动态化读取，您**不再需要**在 Cloudflare 中配置诸如 GitHub 账户、仓库名或 R2 域名等复杂的环境变量。

您只需保留一个**可选配置**作为安全备用：

在同一个 **Settings** 页面，点击左侧的 **Environment variables**。在 **Production（生产环境）** 处点击 **Add variables**，填入：

* **`ADMIN_PASSWORD`**：您自定的备用管理员密码。
  * *此密码为底层物理密码。当数据库尚未初始化、D1 连接异常或您不慎忘记了后台密码时，可用于紧急登录后台进行重置。*

*配置完成后，请返回项目的 **Deployments（部署）** 选项卡，在最新一笔部署记录右侧点击三个点，选择 **Retry deployment（重新部署）** 激活这些绑定和环境变量。*

---

## 🎉 第五阶段：进入后台与使用

1. **进入后台**：在浏览器中直接访问：**`您的博客域名/admin.html`**（例如：`https://blogs.xqdj.qzz.io/admin.html`）。
2. **首次登录**：输入在第二阶段中 D1 初始化的密码 **`admin123`** 登录。
3. **安全修改密码**：点击左下角的“改密”链接。新密码将直接加密写入 D1 数据库中实时生效。
4. **在线配置**：直接在管理面板的“站点全局配置”中，在线修改 R2 访问域名、网站标题、副标题、一二级导航菜单并保存，首页即可瞬间完成更新，告别每次修改配置都需要重新部署代码的繁琐流程！

---

## 🆕 新增功能部署教程：全文搜索 / 支付宝当面付 / 游客付费解锁

### 1. 执行数据库迁移

打开项目根目录下的 `migrations_new_features.sql` 文件，登录 Cloudflare 控制台 -> D1 -> 进入您的 `blog-db` 数据库 -> **Console（控制台）** 选项卡，按文件中的**第一步、第二步、第三步**分别粘贴执行（第一步的两条 `ALTER TABLE` 语句请分开各执行一次）。

### 2. 关键词全文搜索

无需额外配置。迁移执行后，首页的“文章检索”框即可搜索**标题、摘要、正文**三项内容。后续在后台发布或编辑文章时，正文纯文本会自动同步缓存，用于搜索匹配。

### 3. 配置支付宝当面付

> 📌 提示：支付宝当面付的配置入口已从「站点全局配置」迁移到新的独立一级菜单「**支付设置**」（见下方第六节），字段内容与保存方式都没有变化，仍然是写入同一个 D1 `config` 表。

1. 登录 [支付宝开放平台](https://open.alipay.com)，创建网页/移动应用并开通「当面付」能力。
2. 在应用的「开发设置」中，使用密钥生成工具生成一对 RSA2 密钥，上传应用公钥，获取**应用私钥**和**支付宝公钥**。
3. 进入博客后台 -> **支付设置** -> 找到「💰 支付宝当面付」区域：
   - 勾选「启用支付宝当面付」
   - 填入 **APPID**、**应用私钥**、**支付宝公钥**（私钥/公钥只需粘贴内容本身，不含 `-----BEGIN/END-----` 头尾）
   - 网关地址默认即可（除非使用沙箱环境）
4. 点击「更新支付设置」保存，密钥仅保存在您自己的 D1 数据库中。

> ⚠️ 支付宝的**异步通知地址**会自动指向 `您的博客域名/api/pay-notify`，无需手动在支付宝后台配置，系统下单时会自动带上。

### 4. 设置文章付费与付费墙分界

1. 在后台「撰写新教程」或编辑已有文章时，找到「付费价格（元，0 为免费）」输入框，填入大于 0 的金额即视为付费文章。
2. 在正文编辑器中，在希望“游客可免费试读”与“需付费解锁”的分界处，插入标记：`<!--paywall-->`（纯文本，粘贴在独立一行即可）。标记前的内容任何人可读，标记后的内容需支付后方可查看。
3. 若不插入该标记，整篇正文都会被视为付费内容，游客只能看到文章摘要。

游客打开付费文章时，会看到付费墙和「支付宝扫码解锁」按钮；扫码支付成功后页面会自动解锁全文，并在浏览器本地保存解锁凭证，同一浏览器下次访问无需重复付费。若清除了浏览器数据，可点击付费墙下方“点此用订单号恢复解锁”，输入当时支付后获得的订单号找回。


---

## 🆕 本轮新增功能部署教程：多渠道支付 / 订单管理 / 水印压缩 / 文章置顶 / 日夜模式 / 页脚改版

### 1. 执行数据库迁移（续）

打开项目根目录下的 `migrations_new_features.sql` 文件，在**已经执行过第一、二、三步**的基础上，继续按文件中标注的**第四步、第五步**，登录 Cloudflare 控制台 -> D1 -> 进入您的 `blog-db` 数据库 -> **Console（控制台）** 选项卡，依次粘贴执行：

- **第四步**：为 `posts` 表新增 `is_pinned` 置顶字段（`ALTER TABLE posts ADD COLUMN is_pinned INTEGER DEFAULT 0;`）。
- **第五步（可选）**：预先写入本轮新增的支付渠道 / 页脚版权 / 水印 / 图片压缩相关配置的默认值。即使跳过这一步，只要您在后台「支付设置」「站点全局配置」页面点击过一次保存，这些 key 也会被自动写入 D1，不影响功能使用。

> ⚠️ 和之前一样，请**逐条执行** `INSERT OR IGNORE` 语句，不要把整段粘贴后一次性执行（取决于您使用的 D1 控制台版本，有的版本支持多语句一次执行，分条执行更保险）。

### 2. 支付设置：四渠道统一管理

后台新增了独立的一级菜单「**💳 支付设置**」，与「⚙️ 站点全局配置」区分开，集中管理以下四种支付渠道。保存时仍然统一调用 `POST /api/config` 接口写入同一个 D1 `config` 表，没有新建单独的配置接口。

#### 2.1 支付宝当面付

迁移说明见上方第 3 节，功能与字段均未改变，只是菜单位置变化。

#### 2.2 易支付（epay）/ 码支付类第三方接口

1. 向您使用的易支付/码支付服务商（例如自建的彩虹易支付、兼容易支付协议的第三方码支付平台）申请商户账号，获取 **PID（商户号）** 与 **商户密钥 Key**，并记下其**接口地址**（形如 `https://pay.example.com`）。
2. 进入后台「支付设置」->「🟢 易支付 / 码支付类第三方接口」区域：
   - 勾选「启用易支付」
   - 填入接口地址、商户 PID、商户密钥 Key
3. 保存后，前台付费墙会出现「易支付（微信/支付宝）」按钮。点击后会在新窗口打开 `{接口地址}/submit.php?...` 跳转页面完成支付，支付完成后页面会轮询自动解锁。
4. 签名算法为 `MD5(按 key 升序拼接的参数字符串 + 商户密钥)`，与绝大多数易支付/码支付系统的经典页面跳转方式（V1）兼容。由于 Cloudflare Workers 的 Web Crypto 不支持 MD5，`functions/api/_epay.js` 内置了一份纯 JS 实现的 MD5 算法（公开算法，非网络请求）。
5. 异步通知地址固定为 `您的域名/api/pay-epay-notify`，下单时会自动带上，无需在易支付后台手动配置。

#### 2.3 HashPay（加密货币支付）

1. 向您对接的 HashPay / 数字货币收款网关申请商户账号，获取**接口地址**、**商户 ID（Merchant ID）**、**API Key**。
2. 进入后台「支付设置」->「🪙 HashPay（加密货币支付）」区域，勾选启用并填入以上三项。
3. 本项目采用 **HMAC-SHA256** 对称密钥签名（密钥为 API Key），通过 Web Crypto 原生实现，不依赖 RSA/PEM 证书解析，更适合 Cloudflare Pages Functions 的 edge runtime。
4. ⚠️ 需要特别说明：HashPay 并非一个有统一公开协议的单一网关，不同的部署可能使用不同的签名方式。`functions/api/_hashpay.js` 给出的是一套可直接运行、功能完整的通用对称签名实现；如果您实际对接的网关文档要求不同的签名算法（例如 RSA 非对称签名），请按其文档调整该文件中的 `hmacHex` / `call` / `verifyNotify` 函数。
5. 回调地址固定为 `您的域名/api/pay-hashpay-notify`。

#### 2.4 Stripe（国际信用卡支付）

1. 登录 [Stripe Dashboard](https://dashboard.stripe.com) -> 开发者 -> API 密钥，获取 **Secret Key**（`sk_live_...` 或测试环境 `sk_test_...`）。
2. 在 Stripe Dashboard 的「Webhook」页面新增一个端点，地址填 `您的域名/api/pay-stripe-notify`，监听事件选择 `checkout.session.completed`（建议同时勾选 `checkout.session.async_payment_succeeded`），创建后获取 **Signing Secret**（`whsec_...`）。
3. 进入后台「支付设置」->「💳 Stripe（国际信用卡支付）」区域，勾选启用并填入 Secret Key 与 Webhook Signing Secret。
4. 本功能使用 **Stripe Checkout Session** 模式：服务端 `functions/api/_stripe.js` 用 `fetch` 直接调用 Stripe REST API 创建会话并生成收银台链接，不依赖 `stripe-node` SDK（edge runtime 对 Node 原生 SDK 的兼容性有限）；Webhook 验签使用 Stripe 官方文档描述的 HMAC-SHA256 算法，同样用 Web Crypto 原生实现。
5. 前台点击 Stripe 按钮后会在新窗口打开 Stripe 官方收银台完成支付，随后页面轮询自动解锁。

#### 2.5 前台按钮如何决定显示哪些渠道

新增了公开接口 `GET /api/pay-channels`，只返回**已启用且配置字段齐全**的渠道列表（仅 `id` + `label`，不包含任何密钥），前台付费墙据此动态渲染一个或多个支付按钮。这样设计是为了避免前台直接读取 `/api/config` 来判断渠道是否启用时，连带暴露密钥字段——`/api/config` 的公开 GET 请求现在完全不会返回任何支付相关字段，所有渠道密钥与开关都只有管理员鉴权请求可见。

### 3. 订单管理

后台新增了一级菜单「🧾 订单管理」，对应新建的 `functions/api/orders.js` 接口：

- `GET /api/orders?status=&page=&limit=`：按状态（`pending` 待支付 / `paid` 已支付 / `expired` 已过期）筛选、分页查看全部订单，展示文章标题、金额、渠道、状态、创建时间、支付时间。
- `POST /api/orders`（body: `{ orderId, action: 'mark_paid' }`）：当某个支付渠道的自动回调因网络等原因未能送达时，管理员可在列表中点击「标记已支付」人工对账，effectively 等同于渠道回调写入的效果。
- 该接口与其他后台接口一样，依赖 `Authorization` 请求头传入管理员密码完成鉴权。

### 4. 文章置顶

1. 执行上方「数据库迁移（续）」的**第四步**后，`posts` 表新增 `is_pinned` 字段。
2. 在后台「撰写新教程」/ 编辑已有文章时，表单中新增了「📌 置顶（优先于权重与日期，始终显示在列表最前）」开关，勾选后保存即可。
3. 首页列表与文章列表接口的排序规则已调整为 `is_pinned DESC, weight DESC, date DESC`：置顶文章永远排在最前，其余文章仍按原有的权重、日期规则排序。

### 5. 图片水印与压缩：Edge Runtime 限制与前端方案

Cloudflare Pages Functions 运行在 edge runtime（V8 isolate），**没有 `node-canvas`、`sharp` 等依赖原生二进制的像素级图像处理库**，`functions/api/upload.js` 无法在服务端直接给图片叠加文字水印或做有损压缩——这是如实的技术限制，不是遗漏。

采用的变通方案是：**后台保存压缩/水印参数 -> 管理员浏览器本地用 `<canvas>` 实际处理图片 -> 处理完再上传**：

1. 在后台「站点全局配置」页新增了「🖼️ 图片文字水印」（文字内容、位置：右下角/居中/左下角、字体大小、透明度）与「🗜️ 图片压缩参数」（压缩质量 1-100、最大宽度 px）两组配置，保存方式与其他站点配置一致。
2. 「撰写新教程」上传封面图 / 在 Vditor 编辑器中粘贴或拖拽上传图片时，`admin.html` 中的 `processImageBeforeUpload()` 函数会：
   - 用 `<canvas>` 把图片按「最大宽度」等比缩放；
   - 如果水印已启用，在画布上按设定的位置/字号/透明度描边绘制水印文字；
   - 用设定的压缩质量导出为 JPEG/PNG/WebP，再把处理好的文件上传到 `/api/upload`。
3. `functions/api/upload.js` 本身只负责把收到的文件原样写入 R2，不做任何二次处理；文件顶部有详细注释说明这一限制与方案。
4. 矢量图（SVG）与动图（GIF）不会被上述流程处理（直接原样上传），避免破坏动画或矢量效果。

> 💡 如果您希望将来做到服务端像素级处理，可以考虑接入 [Cloudflare Images](https://developers.cloudflare.com/images/) 付费服务（它提供真正的服务端图像处理 API），但这超出了本次改造的范围，这里不做强行模拟。

### 6. 日/夜模式

1. 前台 `index.html` 右下角新增了一个浮动的圆形按钮（☀️ / 🌙 图标切换），点击可在日间/夜间模式之间切换。
2. 实现方式：Tailwind CDN 的 `tailwind.config` 中设置了 `darkMode: 'class'`，切换时给 `<html>` 元素添加/移除 `dark` class，并把选择保存到 `localStorage`（`theme` 键，取值 `dark` / `light`）；页面每次加载时会先读取 `localStorage`，如果用户从未手动选择过，则跟随系统的 `prefers-color-scheme`。
3. 首页的导航栏、卡片、文章列表、侧边栏（搜索框、热门文章）、文章正文（启用了 Tailwind Typography 的 `dark:prose-invert`）、付费墙、支付弹窗等主要区域都补充了 `dark:` 前缀的配色类，保证夜间模式下背景深色、文字浅色、不出现刺眼的纯白卡片；没有逐像素精修，但观感基本协调。

### 7. 页脚改版：隐私政策 / 免责声明 / 站点地图 + 可编辑版权

1. `index.html` 原来的页脚文案「blogs.xqdj.qzz.io • 自适应 6.5 极速前端版」与「Powered by Cloudflare Pages」已移除，替换为三个链接：**隐私政策**、**免责声明**、**站点地图**，分别对应项目根目录下新建的 `privacy.html`、`disclaimer.html`、`sitemap.html`。这三个页面复用了首页的视觉风格（含日夜模式），内容是**通用模板文案**，请根据您站点的实际情况自行修改里面的具体条款。
2. 页脚左侧新增了一行可由后台编辑的版权文字，默认值为 `© 2026 blogs.xqdj.qzz.io`，存储在 `config` 表的 `site_copyright` 字段中：
   - `GET /api/config` 会在公开响应中返回该字段（它不属于敏感字段）；
   - 在后台「站点全局配置」页新增了「页脚版权文字」输入框，修改后点击「更新配置」即可保存；
   - `index.html` 加载时会从 `/api/config` 获取该字段并显示在页脚左侧。

---

## 📋 本轮改动涉及文件一览

由于本地环境没有 git 命令行工具，无法自动提交/推送，请将下列文件在 GitHub 网页上逐个覆盖上传 / 新建到您 fork 的仓库对应路径。

**全新文件：**

- `functions/api/_epay.js`
- `functions/api/_hashpay.js`
- `functions/api/_stripe.js`
- `functions/api/pay-epay.js`
- `functions/api/pay-epay-notify.js`
- `functions/api/pay-hashpay.js`
- `functions/api/pay-hashpay-notify.js`
- `functions/api/pay-stripe.js`
- `functions/api/pay-stripe-notify.js`
- `functions/api/pay-channels.js`
- `functions/api/orders.js`
- `privacy.html`
- `disclaimer.html`
- `sitemap.html`

**修改的已有文件：**

- `functions/api/config.js`
- `functions/api/posts.js`
- `functions/api/upload.js`
- `index.html`
- `admin.html`
- `migrations_new_features.sql`
- `README.md`

---

## 🆕 第四轮更新：付费墙重复渲染修复 / 悬浮按钮调整 / 站点地图 / 安全自查 / 文章标签 / 上一篇下一篇导航

### 0. 🐞 紧急 Bug 修复：付费墙重复渲染

**现象**：付费文章详情页有时会堆叠出现两个一模一样的付费墙模块，且免费预览内容没有正常显示。

**根因**：`index.html` 的 `loadPost()` 函数里，`<div id="paywall-box">` 是通过
`postContent.parentNode.insertBefore(box, postContent.nextSibling)` 插入的，它是
`#post-content` 的**兄弟节点**、不是子节点。而每次切换文章时，代码只执行了
`postContent.innerHTML = ...`，这只会清空 `#post-content` 内部的内容，并不会清掉
已经插入在它后面的旧 `#paywall-box`。原来的逻辑只有在 `data.locked === false` 的分支里才会
`document.getElementById('paywall-box').remove()`，而对于“一直是付费墙”的文章（用户来回切换、
或重复进入同一篇付费文章），旧付费墙永远不会被清除，每次 `renderPaywall()` 都会在它后面再插入
一个新的，造成堆叠。同时由于没有对并发/过期请求做任何防护，快速切换文章时较早请求的回调也可能
在较新请求之后才返回，把旧内容写回当前页面。

**修复方案**（`index.html`）：
1. 新增 `removePaywallBox()`，用 `document.querySelectorAll('#paywall-box')` 一次性清除
   DOM 中**所有**同 id 的付费墙节点（而不是 `getElementById` 只处理一个），可以自愈此前已经
   累积的重复节点。
2. `loadPost()` 内部：
   - 进入函数的**第一步**就调用一次 `removePaywallBox()`（切换文章前，先清掉上一篇残留的）；
   - `fetch` 返回后、往 `#post-content` 写入新内容**之前**再调用一次（防御性二次清理）；
   - `renderPaywall()` 函数体内部**自己也**在插入新 box 之前调用一次（防御性三次清理），
     这样即使该函数被其他代码路径直接调用，也不会制造出多个付费墙。
   - 引入自增序号 `postLoadSeq`：每次 `loadPost()` 调用都会生成一个本次专属的 `mySeq`，
     异步结果返回后先核对 `mySeq === postLoadSeq` 是否仍然成立，不成立（意味着在此期间又有更新的
     一次 `loadPost` 调用发生）就直接 `return`，不再写入 DOM、不再调用 `renderPaywall()`。
3. 是否渲染付费墙完全由接口返回的 `data.locked` 字段决定，与 `data.content`（免费预览部分）
   是否为空字符串无关：`postContent.innerHTML = data.content ? marked.parse(data.content) : ''`，
   `data.content` 为空时只是把正文区域清空，不会产生任何多余的“空白块”，也不会触发额外的渲染逻辑。

**可推导的正确性证明**：
- 任意时刻 DOM 中出现的 `#paywall-box` 节点数量，只能由 `renderPaywall()` 的
  “先 `removePaywallBox()` 清空、再插入一个新节点”这一组合动作产生，该动作内部是同步执行、
  不可被打断的，所以**单次调用之后**最多存在 1 个。
- `loadPost()` 本身不直接插入节点，只在满足 `data.locked` 时调用一次 `renderPaywall()`；
  而无论 `loadPost()` 被调用多少次、调用间隔多短、网络返回顺序如何乱序，`mySeq` 序号检查都保证
  只有“最新一次”调用的异步结果能真正执行到 `renderPaywall()` 这一步，过期的调用会在检查处直接
  `return`，不会执行到插入逻辑。
- 综合以上两点：无论多少次调用 `loadPost()`（模拟用户来回切换文章），DOM 中的 `#paywall-box`
  数量在任意时刻都 ≤ 1，不会重复/累积。

### 1. 右侧悬浮按钮组：回到顶部 / 日夜模式切换 / 滚动到底部

原来右下角悬浮的日夜模式切换按钮，调整为固定在**屏幕右侧垂直居中**（`position: fixed; right: 1.25rem; top: 50%; transform: translateY(-50%)`），并在同一组里新增了“回到顶部”“滚动到底部”两个按钮，三者纵向排列、共用同一套圆形悬浮按钮样式（含 `dark:` 深色模式配色，不会在深色模式下出现刺眼的浅色按钮）。

- 回到顶部：`window.scrollTo({ top: 0, behavior: 'smooth' })`
- 滚动到底部：`window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })`
- 日夜切换按钮原有的图标切换逻辑（☀️/🌙）与 `localStorage` 持久化完全未改动，只是外层包裹了一个 flex 容器并调整了定位方式。

### 2. 页脚日夜模式配色自查结论

逐一检查了 `index.html` / `privacy.html` / `disclaimer.html` / `sitemap.html` 四个页面的 `<footer>`：版权文字、分隔线、三个链接均已经带有完整的 `dark:` 前缀类（例如 `bg-white dark:bg-zinc-900`、`border-zinc-100 dark:border-zinc-800`、`text-zinc-400 dark:text-zinc-500`），没有发现浅色模式残留的白色背景或深灰文字在深色背景下看不清的问题。**结论：footer 区域此前的日夜模式改造是完整的，本轮未对 footer 做改动。**

### 3. 站点地图改为动态拉取文章列表

`sitemap.html` 不再是静态占位文案，改为页面加载时分页调用 `./api/posts?page=N&limit=200`
循环拉取全部已发布文章（直到拿满 `total` 条或连续返回空结果为止，并设置了 50 页的安全上限防止
异常数据导致死循环），渲染为标题 + 链接的列表，链接指向 `index.html#/post/{id}`。支持在
**按时间** / **按分类**两种排序方式之间切换，视觉风格与 `index.html` / `privacy.html` /
`disclaimer.html` 保持一致，并复用同一套 `localStorage` 日夜模式判断逻辑。

### 4. 全站安全自查记录

本轮系统性检查了 `functions/api/` 目录下全部接口文件，结论与处理如下（按风险等级）：

| 风险等级 | 问题 | 处理结果 |
| --- | --- | --- |
| 🟡 中 | `functions/api/publish.js`（早期“提交到 GitHub 仓库”发布方案的遗留接口，当前 admin.html 已改为调用 `./api/posts` 不再使用它）鉴权只用 `authHeader !== env.ADMIN_PASSWORD` 直接比较环境变量，没有像其余后台接口那样优先读取 D1 中管理员后台修改过的密码。管理员在后台改密后，这个遗留接口仍然只认旧的环境变量密码，存在鉴权不一致、密码“改了但没完全生效”的风险。 | ✅ 已修复：改为调用与其余接口一致的 `verifyPassword()`（优先查 D1 `config.admin_password`，查不到再回退 `env.ADMIN_PASSWORD`）。 |
| 🟡 中 | 前端多处把文章标题 / 摘要 / 分类 / 系列名 / 导航链接名等“管理员在后台填写的内容”直接通过模板字符串拼进 `innerHTML`（`index.html` 的首页卡片、热门文章列表、分类筛选按钮、自定义导航链接；`admin.html` 的文章列表表格）。如果这些字段中恰好包含 `<img src=x onerror=...>`、`<svg onload=...>` 之类内容（例如管理员账号被盗用，或误粘贴了带标签的文本），会在所有访客 / 管理员自己浏览器中被当作 HTML/脚本解析执行，属于存储型 XSS。 | ✅ 已修复：新增 `escapeHtml()` / `escapeJsString()` 转义辅助函数，对 `index.html`（首页卡片、热门列表、分类筛选、导航链接、文章详情页标题区、付费墙内嵌的 `onclick` 参数、上一篇/下一篇导航）与 `admin.html`（文章列表表格）里所有来自用户（管理员）输入的字段统一转义后再拼接；新增的标签展示则直接用 `element.innerText` 写入，天然免疫此类注入。 |
| 🟡 中 | 文章 `id` 由管理员在新建文章时自由填写，会被直接拼接进多处 HTML 属性（首页卡片 `href`/`title`）、内联 `onclick` 参数（`startPay(...)`/`restoreUnlock(...)`）以及 R2 对象键 `posts/{id}.md`，没有字符白名单限制，理论上可以用一个包含引号/尖括号的 ID 破坏这些位置的语法或引入注入点。 | ✅ 已修复：`functions/api/posts.js` 新增 `ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/`，在 **新建** 文章时强制校验；对已存在于数据库里的历史文章（可能在引入本校验前就使用了其他字符）放行编辑保存，避免破坏已有内容，不做强制迁移。 |
| 🟢 低 | `functions/api/pay-query.js` 允许未登录访客按 `orderId` 查询支付状态并拿回 `access_token`，如果 `orderId` 可被猜测/枚举，理论上能窃取他人已支付内容的解锁凭证。 | ℹ️ 评估后判定风险极低，未做改动：`orderId`（16 字节 = 128 位）与 `access_token`（24 字节 = 192 位）均由 `crypto.getRandomValues` 生成，是密码学安全的随机值而非自增/可预测序列，暴力枚举在计算上不可行；且没有发现任何接口会把别人的 `orderId` 批量暴露出去。若未来想进一步收紧，可以考虑给该接口加 Cloudflare Rate Limiting 规则，但这需要额外的 Cloudflare 侧配置，不在本轮代码改动范围内，留作后续可选项。 |
| 🟢 低 | 所有写操作接口（`posts.js` 发布、`delete.js` 删除、`config.js` 改配置、`orders.js` 标记已支付、`upload.js` 上传图片、`auth.js` 登录/改密）鉴权情况复查。 | ℹ️ 逐一确认：均正确调用了各自文件内的 `verifyPassword()`（或 `auth.js` 本身就是密码校验的来源），没有发现缺失鉴权或可绕过的写接口。唯一的例外就是上面已修复的遗留 `publish.js`。 |
| 🟢 低 | SQL 注入排查：是否存在把用户输入直接拼接进 SQL 文本的情况。 | ℹ️ 逐一确认：所有查询均使用 `.prepare(...).bind(...)` 参数化绑定；唯二两处把变量通过模板字符串拼进 SQL 文本的地方（`posts.js` / `orders.js` 的 `WHERE ${whereClause}`）拼的都是固定的条件模板（如 `"status = ?"`、`"category = ?"`），用户输入本身始终只通过 `.bind()` 传入，不会拼进 SQL 文本本身，不存在注入风险。 |
| 🟢 低 | 密钥/敏感信息泄露排查：`/api/config` 与 `/api/pay-channels` 在非管理员请求下是否会泄露支付私钥/密钥（含本轮涉及的 epay/hashpay/stripe 字段）。 | ℹ️ 逐一确认：`config.js` 的 `ADMIN_ONLY_KEYS` 常量已经完整覆盖 `alipay_*` / `epay_*` / `hashpay_*` / `stripe_*` / `watermark_*` / `compress_*` 全部内部字段，非管理员 GET 请求会被过滤掉这些字段；`pay-channels.js` 的公开响应里只拼装了 `{ id, label }`，代码里完全不存在把密钥字段写进响应体的路径。未发现泄露。 |
| 🟢 低 | CORS：API 是否需要额外的跨域防护。 | ℹ️ 评估后判定无需改动：`functions/api/` 下所有响应都没有设置任何 `Access-Control-Allow-*` 响应头，浏览器因此默认按同源策略处理，第三方站点的网页脚本无法读取这些接口的响应内容，不存在因为过度宽松的 CORS 配置导致的数据泄露风险。 |
| 🟢 低 | CSRF：管理员后台写操作是否需要额外的 CSRF Token 防护。 | ℹ️ 评估后判定无需改动：所有后台写接口的鉴权都是通过显式的自定义 `Authorization` 请求头传递密码（存在 `localStorage`，由前端 JS 显式读取后设置），而不是依赖浏览器自动携带的 Cookie/Session；传统 CSRF 攻击依赖"受害者浏览器自动带上身份凭证"，对这种显式 Header 鉴权方式天然不生效，无需额外引入 CSRF Token 机制。 |
| 🟢 低 | 支付渠道 Webhook（`pay-notify.js` / `pay-epay-notify.js` / `pay-hashpay-notify.js` / `pay-stripe-notify.js`）是否需要管理员密码鉴权。 | ℹ️ 确认设计合理，无需改动：这几个接口是第三方支付平台的服务端回调，不可能携带管理员密码，设计上改为校验各自渠道的加密签名（支付宝 RSA2 验签 / 易支付 MD5 签名 + 商户密钥 / HashPay HMAC-SHA256 / Stripe Webhook HMAC-SHA256），只有签名校验通过才会把订单标记为已支付，等价于另一种形式的身份鉴权。 |

**本轮未执行任何数据库命令或网络部署操作**，以上修复均为纯代码层面的改动。

### 5. 文章标签功能

1. `posts` 表新增 `tags` 字段（`TEXT`，存储英文逗号分隔的标签字符串，例如 `"Cloudflare,教程,D1"`，见下方「本轮数据库迁移」的**第五步**）。
2. 后台「撰写新教程」编辑器里新增了「文章标签」输入框（纯文本输入，用英文逗号分隔，不做标签选择器组件），新建/编辑文章时会一并保存到 `tags` 字段。
3. 前台文章详情页在正文开始前（日期/分类信息下方）新增了标签展示区，以小圆角标签样式呈现（视觉上与分类角标一致的配色逻辑，并适配日夜两种主题）。
4. 首页文章卡片在摘要下方也会可选地展示最多 3 个标签（标签为空时不占位，不强制每篇都展示）。
5. 未做标签筛选页面（优先级低于其他项，按计划跳过）。

### 6. 文章末尾「上一篇 / 下一篇」导航

1. `functions/api/posts.js` 新增轻量能力：`GET /api/posts?neighbor_of={id}`，返回
   `{ prev: {id,title}|null, next: {id,title}|null }`，只在已发布（`status='publish'`）
   文章范围内按 `date` 字段查找：**日期更新（更晚）的文章视为“上一篇”，日期更早的文章视为“下一篇”**
   （前后端的定义保持一致即可，这是本次选定的约定）。
2. `index.html` 在文章正文渲染完成后会自动请求该接口，并在正文末尾渲染“← 上一篇”“下一篇 →”两个
   链接按钮；点击后跳转到 `index.html#/post/{id}`，通过已有的 `hashchange` 路由机制自动重新加载对应文章。

---

## 🧮 本轮数据库迁移（第四轮，请手动在 Cloudflare D1 控制台执行）

> ⚠️ 本轮只新增了 **文章标签** 这一个数据库变更，请在 `migrations_new_features.sql` 文件末尾找到
> 新追加的「**第五步**」注释，单独执行以下一条语句（其余历史步骤如果您之前已经执行过，无需重复执行）：
>
> ```sql
> ALTER TABLE posts ADD COLUMN tags TEXT DEFAULT '';
> ```
>
> 执行方式与之前历次迁移相同：登录 Cloudflare 控制台 -> D1 -> 进入您的 `blog-db` 数据库 ->
> **Console（控制台）** 选项卡 -> 粘贴上面这一条 `ALTER TABLE` 语句 -> 执行。
> **在执行这条语句之前**，后台文章编辑器虽然新增了标签输入框，但保存/编辑文章时会因为
> `posts` 表还没有 `tags` 列而报错，请务必先执行迁移，再使用标签功能。

---

## 📋 本轮（第四轮）改动涉及文件一览

**全新文件：** 无（本轮全部是对已有文件的定点修改）。

**修改的已有文件：**

- `index.html`（付费墙重复渲染 bug 修复、右侧悬浮按钮组、文章标签展示、上一篇/下一篇导航、XSS 转义加固）
- `admin.html`（新增标签输入框、后台表格标题转义加固）
- `sitemap.html`（改为动态拉取文章列表）
- `functions/api/posts.js`（新增 `tags` 字段读写、新增 `neighbor_of` 接口、新增文章 ID 白名单校验）
- `functions/api/post-content.js`（返回值新增 `title`/`date`/`category`/`tags` 元数据字段）
- `functions/api/publish.js`（鉴权方式改为与其余接口一致的 `verifyPassword()`）
- `migrations_new_features.sql`（追加「第五步」`tags` 字段迁移）
- `README.md`（本次更新说明、安全自查记录章节）



---

## 🛠️ 第五轮修复：后台编辑取不出正文 / 无法新增文章 / 订单列表 / 站点地图 / 域名统一

本轮针对线上站点（https://blogs.xqdj.qzz.io）反馈的问题做了如下修复：

1. **后台编辑文章一直卡在“正在从 R2 提取正文内容...”、前台不显示正文**
   - 原因：后台编辑直接由浏览器跨域请求 `site_r2_domain/posts/{id}.md`，并把占位文字写进编辑器，读取慢或失败时容易把占位文字误保存成正文；前台 `post-content.js` 也依赖 R2 公网域名 HTTP 拉取。
   - 修复：新增 `GET /api/post-content?id=xxx&raw=1`（管理员鉴权）供后台读取原始 Markdown；服务端正文读取顺序改为 **R2 绑定直读 → D1 `content_md` 备份 → R2 公网域名 HTTP 兜底**，不再依赖浏览器跨域请求 R2，也不再往编辑器写占位文字（读取期间禁用编辑器并禁止保存）。
2. **后台无法新增文章**
   - 原因：线上 Pages 项目没有绑定 R2 存储桶（`env.MY_BUCKET` 为空），发布接口写入 R2 时报错。
   - 修复：新增 `functions/api/_db.js` 的 `getBucket(env)`，自动识别任意名称的 R2 绑定；发布文章时正文同时备份到 D1 新增字段 `content_md`，即使没有 R2 绑定也能正常发布与读取正文。**请仍在 Cloudflare Pages 项目 Settings → Bindings 中添加 R2 bucket binding，变量名 `MY_BUCKET`（绑定存放图片的存储桶）并重新部署**，图片上传才可用。
3. **后台订单列表“Failed to fetch”**
   - 后台所有请求统一走 `adminFetch()`：自动带鉴权头（密码做 `encodeURIComponent` 编码，兼容中文等非 ASCII 密码）、网络失败自动重试一次、禁用缓存；服务端 `_auth.js` 同时兼容编码前后两种密码形式，并修复了环境变量未设置时 `undefined === undefined` 的鉴权漏洞。
4. **站点地图**
   - `sitemap.html` 改为一条链接一行的完整 URL 列表；新增 `functions/_middleware.js` 按路径分发 `/sitemap.xml`（动态 XML 站点地图）与 `/robots.txt`（指向 sitemap.xml；若域名开启了 Cloudflare 托管 robots.txt 会优先由 Cloudflare 返回）。
5. **域名统一**
   - 全站（页面标题、导航、页脚默认文案、占位符、默认配置、迁移脚本）中的 `blogs.nyc.mn` 已替换为 `blogs.xqdj.qzz.io`，R2 示例域名替换为 `blogsr2.xqdj.qzz.io`。
6. **数据库自动补齐**
   - 服务端首次请求会自动创建缺失的表并补齐 `posts` 表的 `content_text / price_cents / is_pinned / tags / content_md` 字段，无需再手动逐条执行 `ALTER TABLE`（手动执行迁移脚本仍然兼容）。
7. **付费文章无免费预览时不再空白**
   - 付费文章未插入 `<!--paywall-->` 标记时，详情页会先显示文章摘要作为试读说明，再显示付费墙。



---

## 🧩 第六轮新增：仪表盘统计 / 订单清理 / IP 与订单号 / 易支付支付宝微信选择 / 数据备份

1. **仪表盘统计**：后台新增「📊 仪表盘统计」菜单（默认首页），展示文章总数（已发布/草稿）、总阅读量、付费文章数、订单总数（已支付/待支付/过期）、累计收入、近 7 天收入与订单，以及分类/系列分布、阅读量 TOP 5、最近 5 笔订单。数据来自新增接口 `GET /api/stats`（管理员鉴权）。
2. **订单管理增强**：`orders` 表新增 `ip`、`pay_type` 字段（`functions/api/_db.js` 会自动补齐，无需手动迁移）。下单接口会记录客户端 IP（`CF-Connecting-IP`）；订单列表新增「订单号」「IP 地址」列，并支持按订单号 / 交易号 / IP / 文章 ID 搜索。新增 `POST /api/orders` 的 `cleanup` 动作与后台「🧹 一键清理未支付」「清空全部」按钮。
3. **易支付选择支付宝 / 微信**：`POST /api/pay-epay` 支持 `payType: "alipay" | "wxpay"`，订单记录 `pay_type`；前台付费墙把易支付拆成「支付宝支付（易支付）」「微信支付（易支付）」两个按钮，后台订单列表显示为「易支付·支付宝 / 易支付·微信」。
4. **数据备份**：后台新增「💾 数据备份」菜单，点击「下载完整备份（JSON）」会通过 `GET /api/backup` 导出站点配置、全部文章（含正文 `content_md`）与订单记录；R2 中的图片文件不包含在 JSON 内，需在 Cloudflare 控制台另行备份。备份文件含支付密钥与后台密码，请勿公开分享。



---

## 🧩 第七轮更新：备份恢复 / 支付名称与易支付子开关 / 同页支付解锁 / 后台菜单调整

1. **站点全局配置菜单移到底部**：后台左侧菜单顺序调整为 仪表盘统计 → 文章列表管理 → 撰写新教程 → 支付设置 → 订单管理 → 数据备份 → 站点全局配置。
2. **上传备份恢复数据**：`POST /api/backup`（管理员鉴权）接收下载的 JSON 备份，按 ID/键名覆盖恢复 `config`、`posts`（含正文 `content_md`）与 `orders`；不会覆盖后台密码 `admin_password`，也不会删除备份中不存在的记录。后台「💾 数据备份」页面新增文件选择与「上传备份并恢复数据」按钮。
3. **易支付分别开启支付宝 / 微信**：新增配置 `epay_alipay_enabled`、`epay_wxpay_enabled`（默认均为开启），后台「支付设置 → 易支付」新增两个独立开关；`/api/pay-channels` 只返回已开启的支付方式，`/api/pay-epay` 会拒绝未开启的支付方式。
4. **自定义前台支付名称**：新增配置 `pay_name_alipay`、`pay_name_epay_alipay`、`pay_name_epay_wxpay`、`pay_name_hashpay`、`pay_name_stripe`，在后台各支付平台设置处可单独修改前台付费墙按钮显示的文字，`/api/pay-channels` 返回自定义名称。
5. **支付不再跳转新标签页，当前文章页完成解锁**：
   - 易支付：在当前文章页面的弹窗内嵌支付页（iframe），同时提供「点此在当前页面跳转支付」同页兜底链接；支付成功后轮询 `/api/pay-query` 自动关闭弹窗并解锁全文。
   - HashPay / Stripe：当前标签页直接跳转支付页（不再 `window.open` 新标签页），订单号存入 `localStorage.pending_order`，返回文章页后自动查询订单状态并解锁；Stripe 的 `successUrl/cancelUrl` 去掉了会破坏 hash 路由的查询参数。
   - 轮询增加了页面重新可见（`visibilitychange`）时的立即查询与 10 分钟超时保护。



---

## 🧩 第八轮更新：5 分钟支付倒计时 / 同 IP 限单 / 首页父子分类区分 / 首页弹窗通知

1. **订单 5 分钟失效 + 倒计时**：订单有效期由 30 分钟改为 5 分钟（`functions/api/_db.js` 的 `PAY_EXPIRE_MS = 5 * 60 * 1000`）。四个下单接口返回 `expiresAt`；`pay-query` 会把超过 5 分钟的 pending 订单标记为 `expired` 并返回 `expired: true`；后台订单列表与清理前也会先自动过期旧 pending 订单。前台支付弹窗显示「支付剩余时间 mm:ss（超过 5 分钟订单自动失效）」，倒计时结束或轮询返回过期时停止轮询、清掉待支付记录、显示「订单已超时失效，请关闭后重新下单」，之后可重新下单。
2. **同一 IP 限单**：`enforceOrderLimit()` 在下单时检查同一 IP（`CF-Connecting-IP`）：已有未过期待支付订单时返回 429「您有未完成的支付订单，请先完成支付，或等待订单过期（剩余约 N 秒）后再下单」；同一 IP 10 分钟内最多下 5 单，超出返回 429「下单过于频繁，请稍后再试」。
3. **首页父子分类区分**：导航栏的大系列前加了「系列」标签，系列链接改为圆角胶囊样式（选中为琥珀色底）；分类筛选前加了「子分类」标签，两者视觉上明确区分。
4. **首页弹窗通知**：新增公开配置 `site_notice_enabled`、`site_notice_title`、`site_notice_content`、`site_notice_link`，后台「站点全局配置」新增「📢 首页弹窗通知」区域可启用/编辑标题、内容（支持换行）和跳转链接。前台访问首页时弹出通知弹窗，点击「我知道了」或关闭按钮后，同一通知内容不再重复弹出；修改通知内容后会重新弹出。


---

## 🧩 第九轮更新：后台改名 Eyes Blog / 文章采集 / 首页结构重做 / 轮播图

1. **后台改名**：登录页标题、「奶油管理后台」「奶油控制台」等旧名称统一改为 **Eyes Blog 管理后台 / Eyes Blog 控制台**；后台页面标题为「站点名 - Eyes Blog 管理后台」；前台封面缺省占位文字由 `BLOGS` 改为 `EYES BLOG`。
2. **文章采集**：新增 `functions/api/scrape.js`（管理员鉴权，`POST /api/scrape` body `{ url }`）与后台一级菜单「📥 文章采集」。
   - 抓取目标页面后自动定位正文区域（`<article>` / content 容器 / `<main>` / `<body>`），移除脚本、样式、`<pre>/<code>` 代码块、导航、页眉页脚、侧栏、广告、分享、评论、目录、标签、分页、图标等干扰内容。
   - 输出只含标题、段落、列表、引用与图片的纯文本 Markdown；图片过滤掉 icon/logo/avatar/spacer/二维码等无用图，仅保留正文图片，并收集为封面候选。
   - 采集结果可编辑标题/摘要/封面/正文，点「填入编辑器继续编辑」后自动生成合法文章 ID、默认以草稿状态打开编辑器，核对后发布。
3. **首页结构重做**：
   - 删除首页的系列（父分类）与子分类筛选展示。
   - 手机端：左上角显示博客名称，右上角汉堡菜单收纳父分类导航与自定义外链，点击关闭收起。
   - 首页顺序改为：**轮播图（后台开启后显示）→ 文章检索（含站点标题/副标题）→ 最新文章列表 → 热门文章**。
   - 悬浮按钮组（回到顶部 / 日夜切换 / 滚动到底部）在手机端改为右下角小尺寸半透明按钮，避免遮挡正文。
4. **首页轮播图**：新增配置 `site_carousel_enabled`、`site_carousel_items`（最多 10 条：图片、标题、跳转链接），后台「站点全局配置 → 🖼️ 首页轮播图」可启用与编辑，前台支持左右切换、圆点指示与 5 秒自动轮播。


---

## 🧩 第十轮更新：电脑端恢复两栏样式 / 轮播图纯图片跳转 / 菜单精简 / 订单单时间 / 下载卡片与视频插入 / 采集尾巴清理 / 数字后缀 ID

1. **轮播图只显示图片、点击跳转**：去掉轮播图上的标题/网址文字叠层，整张图作为可点击链接（支持完整网址、`#/post/文章ID` 站内链接）；后台每行支持「图片链接, 跳转链接」简写，也兼容旧的「图片链接, 标题, 跳转链接」写法；历史数据里把网址误填在标题栏的会自动识别为跳转链接。
2. **首页精简**：删除首页的站点标题与描述；手机端菜单只保留父分类（已去掉「全部文章」「更多」外链与「管理控制台」按钮）。
3. **电脑端恢复原两栏样式**：桌面端为左侧（轮播图 + 最新文章 + 分页）+ 右侧栏（文章检索 + 热门文章）；手机端顺序保持 轮播图 → 文章检索 → 最新文章 → 热门文章，两处搜索框内容自动同步。
4. **订单管理只保留一个时间**：去掉创建时间列，只显示「时间」列（已支付显示支付时间，未支付显示创建时间）。
5. **数字后缀文章 ID**：新建文章（含采集填入编辑器）未填 ID、含非法字符或重复时，自动生成「标题 slug + 数字后缀」的 ID，如 `post-1`、`my-post-2`，并自动跳过已占用编号。
6. **资源下载卡片与视频插入**：后台编辑器底部新增「⬇️ 插入资源下载卡片」「▶️ 插入 YouTube 视频」「📺 插入哔哩哔哩视频」按钮，插入的下载卡片与 16:9 视频 iframe 在前台正常渲染（支持深色模式）；统一 `post-2` 等数字 ID。
7. **文章采集进一步清洗**：采集结果截掉末尾「相关阅读 / 往年回顾 / 上一篇 / 版权声明 / 客户端公众号推广 / 点赞充电」等整块尾巴，去掉开头孤立的作者昵称/签名短行，整篇重复出现的作者卡片行自动去重，并过滤残留代码语言名、按钮文字、元信息行。


---

## 🧩 第十一轮更新：编辑器工具栏按钮 / 采集图片转存 R2 / 友情链接 / 手机端悬浮按钮居中 / 细节优化

1. **编辑器工具栏集成**：把「插入资源下载卡片」「插入 YouTube 视频」「插入哔哩哔哩视频」三个按钮从底部移到 Vditor 顶部工具栏，与加粗、斜体等按钮同一排（图标按钮，带悬停提示），底部操作栏只保留「取消重置 / 保存更新」。
2. **采集图片转存自己的 R2**：`/api/scrape` 采集文章时自动下载正文图片并写入 R2，再把正文、封面里的原图链接替换成后台配置的 R2 域名（`site_r2_domain`，未配置时回退环境变量/当前域名）；采集结果会提示转存了几张图片，没有 R2 绑定时会提示仍为原站外链。单张图片限 10MB，单次最多转存 60 张，失败自动保留原链接。
  * 同步修复 `getBucket()`：线上 Pages 的 `ASSETS` 是 RPC 代理，访问 `.put` 会返回函数但调用报 `The RPC receiver does not implement the method "put"`，导致之前误把 `ASSETS` 当成 R2 桶、图片上传失败；现在会跳过 `ASSETS`，自动识别任意名称的真实 R2 绑定（例如 `blog-images` / `MY_BUCKET`）。
3. **采集文章 ID 数字后缀**：采集完成后「唯一 ID」自动填入数字后缀 ID（如 `apple-1`、`post-1`），新建/发布文章时也会统一补成数字后缀并避开已占用编号。
4. **友情链接**：后台「站点全局配置」里的「右上角外链导航」改名为「友情链接」，不再显示在导航栏右上角，改为显示在首页右侧栏「热门文章」下方的「友情链接」卡片里（手机端在热门文章下方）。
5. **手机端悬浮按钮居中**：回到顶部、日/夜模式、滚动到底部三个悬浮按钮在手机端也改为右侧垂直居中，与电脑端一致。
6. **删除导航栏黄点**：去掉站点名称左侧的黄色脉冲圆点。


---

## 🧩 第十二轮更新：修复后台编辑保存栏悬浮 / 删除后台黄点 / 采集清洗与单图 / 纯数字文章 ID

1. **后台编辑保存栏不再一直悬浮**：去掉「取消重置 / 保存更新」操作栏的 `sticky bottom-0`，改回编辑器下方正常排布，不再遮挡正文内容。
2. **删除后台左上角小黄点**：去掉侧栏站点名称前面的黄色圆点。
3. **文章采集重写正文识别**：改用轻量 DOM 解析器（支持嵌套标签配对）定位正文容器（`wp-posts-content`、`entry-content`、`article-content` 等），自动排除评论、侧栏、导航、页头页脚、Vue 模板节点（带 `v-if`/`v-for`/`@click`/`:class` 等指令的元素）和未渲染的 `{{ ... }}` 变量，避免出现 `prices.total_discount_price">`、`已售{{ sales_count }}` 之类的模板垃圾；标题末尾的站点名（如 `| 卓创源码网`）也会自动去掉。
4. **正文没有图片时只取一张主图**：例如商品页轮播图库有 8 张，但正文容器里没有图，采集结果只保留页面第一张主图（并转存 R2），不再把轮播图库全部抓进来；标题层级保持原文（h3/h4 不再被整体降级）。
5. **文章 ID 改为纯数字**：新文章/采集文章统一使用纯数字 ID（`#/post/3`、`#/post/4`…），按现有纯数字 ID 最大值递增；采集完成后 ID 输入框自动填入下一个数字 ID，手动填写的非数字 ID 也会自动换成数字 ID。已有旧文章（如 `1`、`2`、`v1-0-3`、`10-5-pc-1`）的 ID 保持不变，编辑旧文章不会改动 ID。


---

## 🧩 第十三轮更新：品牌统一为 Eyes Blog / 头像图标 / GitHub 信息统一

1. **Folio 改为 Eyes Blog**：后台登录页、侧栏、手机端控制台、页面标题、相册/封面缺省占位文字全部统一为 **Eyes Blog**（`EYES BLOG`）。
2. **博客头像与图标**：新增 `assets/avatar.png`（512×512 头像）、`favicon.png`（192×192 站点图标）、`apple-touch-icon.png`（180×180）；前台导航栏、后台登录页、后台侧栏与手机端顶栏、隐私政策/免责声明/站点地图页导航统一显示该头像，所有页面加上 favicon / apple-touch-icon。
3. **GitHub 信息统一**：README 头部 Logo 换为头像、标题改为 **Eyes Blog**、协议徽章与 License 段落由 MIT 修正为 GPL-3.0（与仓库 LICENSE 一致）；仓库名称改为 `eyes-blog`，README 中的 Star 链接同步更新。


---

## 🧩 第十轮更新：仪表盘折线图 / 文章置顶快捷按钮 / 文章页右侧栏 / 首页细节修复

1. **首页加载细节**：`<title>` 默认值改为 `Eyes Blog`，副标题缺省文案由「无服务器数字花园」改为「无服务器个人博客系统」；页脚版权左侧的黄色小圆点已移除。
2. **文章置顶快捷操作**：`POST /api/posts` 新增 `action: "toggle_pin" / "set_pin"`，后台文章列表操作列新增「置顶 / 取消置顶」按钮，列表同时显示 📌 置顶标记，只更新 `is_pinned` 不影响其它字段。
3. **文章详情页右侧栏**：新增配置 `site_post_ad_enabled`、`site_post_ad_image`、`site_post_ad_link`（后台「站点全局配置 → 文章页右侧图片广告」），文章页右侧栏顺序为：图片广告 → 文章目录（根据正文 h1~h6 自动生成，点击平滑滚动）→ 热门文章。
4. **仪表盘统计改为折线图**：将「分类分布 / 系列分布」替换为「浏览量统计」「金额统计」，并用 SVG 折线图展示前 8 篇文章的阅读量 / 已支付金额（含网格刻度、数值标签、悬停提示与合计）。


---

## 🧩 第十一轮更新：近 30 天全站统计折线图 / 两个广告位（可上传图片）

1. **仪表盘统计改为近 30 天全站统计**：新增 `view_stats(day, views)` 表按天累计浏览量（`functions/api/views.js` 每次阅读 +1 时同步累加，东八区日期）；`/api/stats` 返回 `daily_views`、`daily_revenue`（近 30 天每天全站所有文章浏览量 / 所有已支付订单金额）、`views_30d`、`revenue_30d_cents`。仪表盘两张折线图改为展示近 30 天每天的数值，Y 轴刻度改为整数步长，30 个数据点自动稀疏 X 轴日期标签，右上角显示「近 30 天合计」。
2. **两个广告位**：新增配置 `site_ad1_enabled / site_ad1_image / site_ad1_link`、`site_ad2_enabled / site_ad2_image / site_ad2_link`（广告位 1 兼容旧的 `site_post_ad_*` 配置）。后台「站点全局配置 → 🖼️ 广告图片（2 个广告位）」每个广告位支持**点击上传本地图片**（走 `/api/upload` 上传到 R2）或直接粘贴图片链接，并可填点击跳转链接。
3. **广告展示位置**：文章详情页右侧栏顺序为 广告图（广告位 1 → 2）→ 文章目录 → 热门文章 → 友情链接；首页搜索框下方同样依次显示广告位 1 → 2（电脑端在右侧栏搜索框下方，手机端在搜索框下方），再往下是文章列表 / 热门文章 / 友情链接。


---

## 🧩 第十二轮新增：仪表盘访问来源统计（不增加额外请求）

1. **访问来源统计**：新增 `visit_stats` 表，按（天 + 路径 + 国家/地区/城市 + 来源 + 设备/系统/浏览器）聚合计数。
   - `functions/_middleware.js` 在页面导航请求（HTML 页面，排除静态资源 / API / 后台 / 爬虫）时通过 `context.waitUntil` 异步写入 D1；`functions/api/views.js` 在文章阅读请求中同样记录，**不会增加浏览器额外请求，也不会阻塞页面响应**。
   - 国家/地区/城市取自 Cloudflare 边缘节点的 `request.cf`；来源按 Referer 归类为 直接访问 / 站内跳转 / 搜索引擎 / 社交媒体 / 微信 QQ / 外链域名；设备/系统/浏览器按 UA 归类。
   - `functions/api/stats.js` 返回近 30 天 `visits`（总访问次数、按国家/渠道/设备/系统/浏览器/路径的 Top 列表）。
2. **仪表盘展示**：后台仪表盘新增「🌍 访问来源统计（近 30 天）」区域，六张卡片用占比条展示：国家/地区、访问渠道、设备类型、操作系统、浏览器、访问页面（路径）。
3. **性能说明**：每次页面导航仅增加 1 次 D1 UPSERT（同一维度累加，不新增行），使用免费 D1 额度即可；没有引入第三方统计脚本或像素图，不会拖慢前台页面。


---

## 🐞 修复：仪表盘「统计数据加载失败：This promise was created by a request that has since ended」

- 原因：`functions/api/_db.js` 的 `ensureSchema()` 把建表检查的 Promise 缓存在模块级变量 `schemaPromise` 中，后续请求直接复用了上一个请求创建的 Promise；Cloudflare Workers 开启 `handle_cross_request_promise_resolution` 后，跨请求 await 旧 Promise 会抛出该错误（仪表盘 `/api/stats`、以及中间件/`/api/views` 的访问统计写入都会受影响）。
- 修复：不再缓存 Promise，只缓存「是否已检查过」的布尔标记 `schemaDone`；同一 isolate 首次请求执行一次建表/补字段，之后直接返回，每个请求内的异步操作都在自己的请求上下文中完成。


---

## 🧩 第十三轮更新：Typecho / WordPress 备份导入 / 安全加固 / 加载性能与图片懒加载

1. **仪表盘顺序**：恢复为 统计卡片 → 近 30 天折线图 → 阅读量排行 + 最近订单 → 访问来源统计（放最下面）。
2. **导入 Typecho / WordPress 备份**：新增 `functions/api/import.js`（管理员鉴权，`POST /api/import`）与后台「数据备份 → 📥 导入 Typecho / WordPress 博客备份」。
   - 支持 **WordPress 导出 XML（WXR，后台「工具 → 导出」）**：只导入 `post` 类型文章（跳过页面/附件），读取标题、正文 HTML、摘要、发布日期、分类、标签、首图作为封面。
   - 支持 **Typecho 数据库备份（.sql）**：解析 `typecho_contents` / `typecho_metas` / `typecho_relationships` 的 INSERT 语句，读取标题、正文、发布时间（东八区）、分类与标签，跳过页面和附件。
   - 导入的文章自动分配纯数字 ID（接续现有最大数字 ID），已存在相同标题的文章自动跳过；可选择导入为「公开发布」或「隐藏草稿」；正文会移除 `<script>` 与 `on*` 事件属性。
3. **安全加固**：中间件为所有响应加上 `X-Content-Type-Options: nosniff`、`Referrer-Policy`、`X-Frame-Options: SAMEORIGIN`、`Permissions-Policy`、`Content-Security-Policy: frame-ancestors 'self'`；文章采集接口禁止抓取本机/内网/云元数据地址；上传接口限制文件扩展名格式；前台文章链接对文章 ID 做 URL 编码。
4. **加载速度优化**：首页封面图、热门文章缩略图、广告图、轮播图（首张优先加载，其余懒加载）、文章正文图片与视频 iframe 全部启用 `loading="lazy"` / `decoding="async"`；`qrcodejs` 与 `highlight.js` 改为 `defer` 加载；新增 `preconnect` / `dns-prefetch` 加速 CDN 资源加载。


---

## 🐞 修复：后台文章列表加载失败 / 支付密钥保存后不再回显明文

1. **文章列表加载失败**：`admin.html` 的文章列表模板里调用了 `escapeJsString()`（置顶/删除按钮），但该函数只定义在 `index.html` 中，后台页面未定义导致渲染时抛 `ReferenceError`，被 `refreshAdminTable` 的 catch 捕获后显示「列表加载失败。」。已在 `admin.html` 中补上同款 `escapeJsString()` 函数。
2. **支付设置重要信息保存后不显示**：`functions/api/config.js` 新增敏感字段掩码（`alipay_private_key`、`alipay_public_key`、`epay_key`、`hashpay_api_key`、`stripe_secret_key`、`stripe_webhook_secret`）：
   - 管理员 GET `/api/config` 时这些字段只返回 `********`（已设置时）或空字符串，不再返回明文；
   - 保存配置时若对应输入框留空或仍是掩码，则保留数据库中原有的密钥值不变，不会把已保存的密钥覆盖成空；
   - 后台支付设置页面加载后这些输入框清空，并显示占位提示「已保存（留空表示不修改）」。


---

## ✨ 第十五轮更新：文章正文链接新标签打开 / GitHub 预览图

1. **正文链接新标签打开**：文章详情页渲染正文后，自动为正文里的链接（外链、站内路径等，锚点 `#` 与 `mailto:` 除外）加上 `target="_blank" rel="noopener noreferrer"`，点击后在新标签页打开，不离开当前文章页。
2. **GitHub 预览图**：README 新增「🖼️ 效果预览」区域，展示前台首页与后台管理仪表盘两张截图（`assets/preview-home.png`、`assets/preview-admin.png`）；同时更新 README 中过时的仪表盘功能描述。


---

## 🔇 修复：文章视频不自动播放，离开文章页自动停止播放

1. **默认不自动播放**：后台插入 YouTube / 哔哩哔哩视频时，嵌入地址自动加上 `autoplay=0`（B 站也带 `autoplay=0`），并去掉 iframe `allow` 里的 `autoplay` 权限；对文章里已经保存的旧视频嵌入，前端加载文章时也会自动补上 `autoplay=0` 并移除 `allow` 中的 `autoplay`，需要手动点击播放。
2. **离开文章停止播放**：新增 `stopPostMedia()`，在返回首页、切换分类/系列、切换文章前，先把文章正文里的 `<video>/<audio>` 暂停，并把所有视频 `<iframe>` 的 `src` 设为 `about:blank`，避免关闭文章后视频声音还在后台播放。


---

## 🔗 修复：友情链接第 4 条无法保存/显示

1. **解析增强**：后台配置页友情链接解析原来只用英文逗号 `line.split(',')` 切分且取 `parts[1]`，遇到中文逗号（，）、Tab 分隔或链接里本身带逗号时会解析失败被静默丢弃。现在支持英文逗号、中文逗号、Tab、空格分隔，只按第一个分隔符切分（链接里的逗号会完整保留），未写协议的域名自动补 `https://`；格式错误的行会弹窗提示具体行号，不再静默丢弃。
2. **编辑框加大**：友情链接输入框行数由 4 行增加到 6 行，方便查看和编辑 4 条以上链接。


---

## 🖼️ 新增：站点全局配置可自定义站点图标（Logo / favicon）

1. **后台设置**：站点全局配置新增「站点图标（Logo / favicon）」：可直接粘贴图片链接，或点「上传」把本地图片上传到 R2，支持实时预览与「恢复默认」；保存后写入 `config.site_icon`。
2. **全站同步**：前台导航栏图标、后台登录页/侧栏/手机端头像、浏览器标签页 favicon 与 Apple touch icon 全部读取该设置；隐私政策、免责声明、站点地图页也会同步图标。留空时使用默认 `favicon.png` / `apple-touch-icon.png`。


---

## 🖌️ 新增：水印最小尺寸限制 / 后台添加（删除）分类

1. **文字水印最小尺寸**：站点全局配置 → 图片文字水印新增「不添加水印的最小宽度（px，0 为不限制）」（`config.watermark_min_width`，默认 0）。上传图片时若图片最终宽度小于该值则自动跳过水印绘制（仍可正常压缩上传）；本地实测 200px 图片在水印阈值 300px 时无水印，阈值 0 时正常绘制水印。
2. **后台添加分类**：
   - 站点全局配置的「二级子分类标签列表」下方新增分类标签列表与「输入新名称 + ＋ 添加分类」输入框，点 × 可删除分类；添加/删除会立即保存到 `site_categories`（新增 `POST /api/config` 的 `action: "set_categories"` 轻量接口，不影响其他配置）。
   - 撰写新教程的「二级子分类选择」旁边新增「＋」快捷按钮，弹窗输入名称即可新增分类、立即保存并自动选中该分类。
