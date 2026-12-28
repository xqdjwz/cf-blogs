-- ============================================================
-- blogs-main 数据库迁移脚本（合并版，一次性在 Cloudflare D1 控制台执行）
-- ============================================================
-- 使用方法：
-- 1. 登录 Cloudflare 控制台 -> D1 -> 进入你的 blog-db 数据库 -> Console（控制台）选项卡
-- 2. 下面分成 A / B / C 三个批次，按顺序复制粘贴执行：
--    - 批次 A：6 条 ALTER TABLE，D1 控制台不支持一次粘贴多条 ALTER 语句，
--              请【逐条】复制粘贴执行（每条很短，6 次点击 Execute 大概 20 秒搞定）
--    - 批次 B：1 条 CREATE TABLE + 1 条 CREATE INDEX，可以一次性整段粘贴执行
--    - 批次 C：全部 INSERT OR IGNORE 默认配置，可以一次性整段粘贴执行
-- 如果你是第一次部署这个项目（之前从未执行过任何旧版本的迁移脚本），
-- 按顺序跑完 A → B → C 即可，不需要再找旧文件。
-- 如果你之前已经执行过部分旧迁移，重复执行是安全的：
-- ALTER TABLE 已存在的列会报错（可忽略，说明已添加过），
-- CREATE TABLE / INDEX 用了 IF NOT EXISTS，INSERT 用了 OR IGNORE，重复跑不会覆盖已有数据。

-- ============================================================
-- 批次 A：posts 表结构变更（请逐条单独执行，不要整段粘贴）
-- ============================================================
ALTER TABLE posts ADD COLUMN content_text TEXT DEFAULT '';
ALTER TABLE posts ADD COLUMN price_cents INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN is_pinned INTEGER DEFAULT 0;
ALTER TABLE posts ADD COLUMN tags TEXT DEFAULT '';
-- 正文 Markdown 备份（未绑定 R2 存储桶时也能保存/读取文章正文；服务端启动时也会自动补齐该字段）
ALTER TABLE posts ADD COLUMN content_md TEXT DEFAULT '';
-- 订单记录 IP 地址与支付方式（alipay / wxpay，易支付区分支付宝与微信；服务端也会自动补齐）
ALTER TABLE orders ADD COLUMN ip TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN pay_type TEXT DEFAULT '';

-- ============================================================
-- 批次 B：订单表（支付宝/易支付/HashPay/Stripe 共用同一张订单表）
-- 可一次性整段粘贴执行
-- ============================================================
CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    channel TEXT NOT NULL DEFAULT 'alipay',
    status TEXT DEFAULT 'pending',
    trade_no TEXT DEFAULT '',
    access_token TEXT NOT NULL,
    created_at INTEGER,
    paid_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_orders_post ON orders(post_id, status);

-- ============================================================
-- 批次 C：全部功能的默认配置初始值（支付宝/易支付/HashPay/Stripe/
-- 水印/图片压缩/版权文案），可一次性整段粘贴执行。
-- 即使不执行这一批，后台各配置页面保存一次也会自动写入这些 key，
-- 这里提前写入只是为了让 GET /api/config 在你首次保存前也能拿到统一默认值。
-- ============================================================
INSERT OR IGNORE INTO config (key, value) VALUES ('alipay_enabled', '0');
INSERT OR IGNORE INTO config (key, value) VALUES ('alipay_app_id', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('alipay_private_key', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('alipay_public_key', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('alipay_gateway', 'https://openapi.alipay.com/gateway.do');

INSERT OR IGNORE INTO config (key, value) VALUES ('epay_enabled', '0');
INSERT OR IGNORE INTO config (key, value) VALUES ('epay_api_url', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('epay_pid', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('epay_key', '');

INSERT OR IGNORE INTO config (key, value) VALUES ('hashpay_enabled', '0');
INSERT OR IGNORE INTO config (key, value) VALUES ('hashpay_api_url', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('hashpay_merchant_id', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('hashpay_api_key', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('hashpay_currency', 'CNY');

INSERT OR IGNORE INTO config (key, value) VALUES ('stripe_enabled', '0');
INSERT OR IGNORE INTO config (key, value) VALUES ('stripe_secret_key', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('stripe_webhook_secret', '');

INSERT OR IGNORE INTO config (key, value) VALUES ('watermark_enabled', '0');
INSERT OR IGNORE INTO config (key, value) VALUES ('watermark_text', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('watermark_position', 'br');
INSERT OR IGNORE INTO config (key, value) VALUES ('watermark_font_size', '24');
INSERT OR IGNORE INTO config (key, value) VALUES ('watermark_opacity', '0.5');

INSERT OR IGNORE INTO config (key, value) VALUES ('compress_quality', '80');
INSERT OR IGNORE INTO config (key, value) VALUES ('compress_max_width', '1600');

INSERT OR IGNORE INTO config (key, value) VALUES ('site_copyright', '© 2026 blogs.xqdj.qzz.io');
