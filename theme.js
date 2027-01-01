// Eyes Blog 主题配色脚本：默认经典琥珀 + 2 套高级配色（极光紫 / 松石青）
// 1) 把 Tailwind 的 zinc / amber / indigo / slate / gray 色阶映射到 CSS 变量（theme.css），
//    切换 html[data-color-theme] 就能让前台、后台所有组件一起换色（含日间/夜间模式）。
// 2) 提供配色切换按钮的渲染与主题面板开关，选择结果保存在 localStorage 的 colorTheme 里，前后台共用。
(function () {
    const THEMES = [
        { id: 'amber',  name: '经典琥珀', desc: '默认 · 黑金质感', swatch: 'linear-gradient(135deg,#f59e0b,#27272a)' },
        { id: 'violet', name: '极光紫',   desc: '高级 · 暮光紫调', swatch: 'linear-gradient(135deg,#a78bfa,#4c1d95)' },
        { id: 'teal',   name: '松石青',   desc: '高级 · 冷调松石', swatch: 'linear-gradient(135deg,#2dd4bf,#134e4a)' }
    ];
    const KEY = 'colorTheme';
    const VALID = new Set(THEMES.map(t => t.id));

    function normalizeTheme(id) {
        return VALID.has(id) ? id : 'amber';
    }
    function getCurrentTheme() {
        return normalizeTheme(document.documentElement.getAttribute('data-color-theme'));
    }

    // ---- 扩展 Tailwind 配置：保留各页面原有配置，只把常用色阶映射到 CSS 变量 ----
    function cssVarScale(prefix) {
        const scale = {};
        [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].forEach(n => {
            scale[n] = `rgb(var(--c-${prefix}-${n}) / <alpha-value>)`;
        });
        return scale;
    }
    (function extendTailwindConfig() {
        const prev = (window.tailwind && window.tailwind.config) || {};
        const prevTheme = prev.theme || {};
        const prevExtend = prevTheme.extend || {};
        window.tailwind = window.tailwind || {};
        window.tailwind.config = {
            ...prev,
            darkMode: prev.darkMode || 'class',
            theme: {
                ...prevTheme,
                extend: {
                    ...prevExtend,
                    colors: {
                        ...(prevExtend.colors || {}),
                        zinc: cssVarScale('zinc'),
                        amber: cssVarScale('amber'),
                        indigo: cssVarScale('indigo'),
                        slate: cssVarScale('slate'),
                        gray: cssVarScale('gray')
                    }
                }
            }
        };
    })();

    // 尽早应用保存的配色，避免页面闪烁
    let savedTheme = 'amber';
    try { savedTheme = localStorage.getItem(KEY) || 'amber'; } catch (e) {}
    document.documentElement.setAttribute('data-color-theme', normalizeTheme(savedTheme));

    function escapeAttr(str) {
        return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function optionHtml(theme, compact) {
        if (compact) {
            return `<button type="button" class="theme-option" data-theme-btn="${theme.id}" onclick="applyColorTheme('${theme.id}')" title="${escapeAttr(theme.name)} · ${escapeAttr(theme.desc)}">` +
                `<span class="theme-swatch" style="background:${theme.swatch}"></span>` +
                `<span class="theme-option-name">${escapeAttr(theme.name)}</span></button>`;
        }
        return `<button type="button" class="theme-option" data-theme-btn="${theme.id}" onclick="applyColorTheme('${theme.id}')" title="${escapeAttr(theme.name)} · ${escapeAttr(theme.desc)}">` +
            `<span class="theme-swatch" style="background:${theme.swatch}"></span>` +
            `<span class="min-w-0"><span class="theme-option-name">${escapeAttr(theme.name)}</span><div class="theme-option-desc">${escapeAttr(theme.desc)}</div></span>` +
            `<span class="theme-option-check">✓</span></button>`;
    }

    function updateThemeUI() {
        const current = getCurrentTheme();
        document.querySelectorAll('[data-theme-btn]').forEach(btn => {
            const active = btn.getAttribute('data-theme-btn') === current;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    function renderThemeSwitchers() {
        document.querySelectorAll('[data-theme-switcher]').forEach(el => {
            const compact = el.getAttribute('data-theme-switcher') === 'compact';
            el.classList.add('theme-switcher');
            if (compact) el.classList.add('theme-switcher--compact');
            el.innerHTML = THEMES.map(t => optionHtml(t, compact)).join('');
        });
        updateThemeUI();
    }

    function closeThemePanel() {
        const panel = document.getElementById('theme-panel');
        if (panel) panel.classList.add('hidden');
    }

    window.EYES_THEMES = THEMES;
    window.getColorTheme = getCurrentTheme;
    window.closeThemePanel = closeThemePanel;
    window.applyColorTheme = function (id, persist) {
        const next = normalizeTheme(id);
        document.documentElement.setAttribute('data-color-theme', next);
        if (persist !== false) {
            try { localStorage.setItem(KEY, next); } catch (e) {}
        }
        updateThemeUI();
        closeThemePanel();
        document.dispatchEvent(new CustomEvent('color-theme-change', { detail: { theme: next } }));
    };
    window.toggleThemePanel = function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        const panel = document.getElementById('theme-panel');
        if (!panel) return;
        panel.classList.toggle('hidden');
        updateThemeUI();
    };

    // 监听其他标签页切换配色（前台/后台同步）
    window.addEventListener('storage', (e) => {
        if (e.key === KEY && e.newValue) window.applyColorTheme(e.newValue, false);
    });

    // 点击面板外部时关闭配色面板
    document.addEventListener('click', (e) => {
        const panel = document.getElementById('theme-panel');
        if (!panel || panel.classList.contains('hidden')) return;
        if (panel.contains(e.target)) return;
        const btn = document.getElementById('palette-toggle-btn');
        if (btn && (btn === e.target || btn.contains(e.target))) return;
        panel.classList.add('hidden');
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', renderThemeSwitchers);
    } else {
        renderThemeSwitchers();
    }
})();
