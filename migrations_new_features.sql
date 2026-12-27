-- blogs-main 新功能数据库迁移脚本
-- 请在 Cloudflare D1 控制台的 Console（控制台）选项卡中，分步、逐句执行以下 SQL

-- 第一步（为 posts 表新增：全文搜索缓存字段 + 付费价格字段）：
ALTER TABLE posts ADD COLUMN content_text TEXT DEFAULT '';
ALTER TABLE posts ADD COLUMN price_cents INTEGER DEFAULT 0;

-- 第二步（创建订单表，用于记录支付宝当面付的游客付费解锁订单）：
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

-- 第三步（初始化支付宝当面付相关配置，默认关闭，后台页面也可以直接填写保存）：
INSERT OR IGNORE INTO config (key, value) VALUES ('alipay_enabled', '0');
INSERT OR IGNORE INTO config (key, value) VALUES ('alipay_app_id', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('alipay_private_key', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('alipay_public_key', '');
INSERT OR IGNORE INTO config (key, value) VALUES ('alipay_gateway', 'https://openapi.alipay.com/gateway.do');


-- 第四步（为 posts 表新增置顶字段：文章置顶功能。is_pinned=1 的文章永远排在列表最前，
--         其次按 weight 权重，再按 date 日期排序）：
ALTER TABLE posts ADD COLUMN is_pinned INTEGER DEFAULT 0;

-- 第五步（可选，初始化本轮新增的支付渠道 / 页脚版权 / 水印 / 图片压缩相关配置默认值；
--         即使不执行本步，后台「支付设置」「站点全局配置」页面保存一次也会自动写入这些 key，
--         这里提前写入只是为了让 GET /api/config 在首次保存前也能返回统一的默认值）：
INSERT OR IGNORE INTO config (key, value) VALUES ('site_copyright', '© 2026 blogs.nyc.mn');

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

-- 第五步（为 posts 表新增标签字段：文章标签功能，标签以英文逗号分隔存储，例如 "Cloudflare,教程,D1"）：
ALTER TABLE posts ADD COLUMN tags TEXT DEFAULT '';
