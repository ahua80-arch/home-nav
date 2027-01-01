import styleCss from "./assets/style.css.txt";
import appJs from "./assets/app.js.txt";
import loginJs from "./assets/login.js.txt";

export const assets = {
  "/assets/style.css": [styleCss, "text/css; charset=utf-8"],
  "/assets/app.js": [appJs, "text/javascript; charset=utf-8"],
  "/assets/login.js": [loginJs, "text/javascript; charset=utf-8"],
};

export const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563eb"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs><rect width="64" height="64" rx="14" fill="url(#g)"/><text x="32" y="45" font-size="34" font-weight="800" fill="#fff" text-anchor="middle" font-family="sans-serif">主</text></svg>`;

function shell(title, body, script) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${title}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/style.css">
</head>
<body>
${body}
${script ? `<script src="${script}" defer></script>` : ""}
</body>
</html>`;
}

export function loginPage() {
  return shell(
    "主页导航 · 登录",
    `<div class="login-wrap">
  <div class="login-card">
    <div class="brand-mark">主</div>
    <h1>主页导航</h1>
    <p>输入密码进入</p>
    <form id="login-form">
      <input id="password" type="password" autocomplete="current-password"
             placeholder="密码" autofocus required>
      <p class="login-error" id="login-error" role="alert"></p>
      <button id="login-submit" class="primary" type="submit">登录</button>
    </form>
  </div>
</div>`,
    "/assets/login.js",
  );
}

export function appPage() {
  return shell(
    "主页导航",
    `<header>
  <div class="header-inner">
    <div class="brand-mark">主</div>
    <span class="brand-name">主页导航</span>
    <div class="header-spacer"></div>
    <button id="theme-btn" type="button">跟随系统</button>
    <button id="add-btn" class="primary" type="button">＋ 添加</button>
    <button id="edit-btn" type="button">管理</button>
    <button id="logout-btn" type="button">退出</button>
  </div>
</header>
<main>
  <div class="hero">
    <h1>主页导航</h1>
    <p class="hero-meta" id="hero-meta"></p>
    <div class="search-box">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="2.2" stroke-linecap="round">
        <circle cx="11" cy="11" r="7"></circle>
        <path d="m20 20-3.8-3.8"></path>
      </svg>
      <input id="search" type="text" placeholder="搜索站点，回车打开第一个" autocomplete="off">
    </div>
  </div>
  <div id="edit-panel">
    <h2>管理</h2>
    <div class="form-row">
      <button id="group-add" type="button">添加分组</button>
      <button id="export-btn" type="button">导出 JSON</button>
      <button id="import-btn" type="button">导入 JSON（替换当前清单）</button>
      <input id="import-file" type="file" accept="application/json,.json" hidden>
    </div>
    <p class="panel-hint">单个站点的编辑、置顶、排序、删除，点卡片右边的 ⋯；分组改名和排序点分组标题旁的 ⋯。</p>
  </div>
  <div id="main"></div>
</main>
<dialog id="link-dialog" class="sheet">
  <h2 id="link-dialog-title">添加站点</h2>
  <div class="sheet-form">
    <label>站点名<input id="link-name" type="text" placeholder="例如 EasyNode" maxlength="60"></label>
    <label>地址<input id="link-url" type="url" placeholder="https://example.com"></label>
    <label>分组<select id="link-group"></select></label>
    <div class="sheet-checks">
      <label><input id="link-pinned" type="checkbox">置顶</label>
      <label><input id="link-enabled" type="checkbox" checked>启用</label>
    </div>
    <div class="sheet-actions">
      <button id="link-cancel" type="button">取消</button>
      <button id="link-save" class="primary" type="button">添加</button>
    </div>
  </div>
</dialog>
<dialog id="group-dialog" class="sheet">
  <h2 id="group-dialog-title">添加分组</h2>
  <div class="sheet-form">
    <label>分组名<input id="group-name" type="text" placeholder="例如 自建服务" maxlength="40"></label>
    <div class="sheet-actions">
      <button id="group-cancel" type="button">取消</button>
      <button id="group-save" class="primary" type="button">保存</button>
    </div>
  </div>
</dialog>
<div id="toast" role="status"></div>`,
    "/assets/app.js",
  );
}

export function configErrorPage() {
  return shell(
    "主页导航 · 未配置",
    `<div class="login-wrap">
  <div class="login-card">
    <div class="brand-mark">主</div>
    <h1>主页导航</h1>
    <p>尚未配置完成：请在 Cloudflare 控制台为这个 Worker 设置
       LOGIN_PASSWORD 和 AUTH_SECRET 两个机密，然后刷新。</p>
  </div>
</div>`,
    null,
  );
}
