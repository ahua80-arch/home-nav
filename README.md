# 主页导航

运行在 Cloudflare Workers 上的个人导航主页：一个密码登录，进去就是常用网站的卡片墙，点开新标签页。清单在线增删改，不用改代码、不用重新部署。

只做核心三件：**密码登录、卡片展示、在线编辑**。没有 iframe 内嵌、健康检查、多用户和主题市场——那些是 Muximux 这类面板的活，这个项目就是它的极简替代。

## 功能

- 单密码登录，会话 cookie 有效期 30 天；连续输错 5 次锁定 15 分钟
- 站点按分组展示，支持置顶、禁用（编辑时可见、平时隐藏）、搜索过滤（回车打开第一个结果）
- 在线编辑：卡片右边的 ⋯ 菜单（编辑 / 置顶 / 禁用 / 排序 / 删除），弹窗添加站点时名称留空会自动抓取网页标题，手机上也能改
- JSON 导入 / 导出，导出文件即备份；导入会整体替换当前清单
- 深浅色跟随系统，可手动切换；移动端自适应
- 清单只存在你自己的 Durable Object 里，登录后才下发；未登录只能看到登录页，公开代码里没有任何站点数据

## 部署

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ahua80-arch/home-nav)

点按钮后按提示填两个机密（都必填）：

- `LOGIN_PASSWORD`：登录密码，自己定一个强密码
- `AUTH_SECRET`：长随机字符串（密码管理器生成或 `openssl rand -base64 32`），不用记；更换它会让所有已登录浏览器退出

部署完成后打开 Worker 地址，登录，点「编辑」添加站点；已有清单 JSON 的话在编辑面板里导入。

想绑自己的域名：在 Cloudflare 控制台打开这个 Worker → 设置 → 域和路由 → 添加自定义域。

本地开发：复制 `.dev.vars.example` 为 `.dev.vars` 并填值，然后 `npm install && npm run dev`。测试：`npm test`。

## 安全说明

- 密码只以机密形式存在 Worker 里，接口永不返回；改密码就是改 `LOGIN_PASSWORD` 机密
- 会话 cookie 为 HttpOnly + Secure + SameSite=Lax，服务端 HMAC 签名，无状态
- 写接口校验同源，站点地址只允许 http/https，页面带 CSP 且不引第三方资源
- 登录失败按来源 IP 计数锁定（只存哈希，不存原始 IP）
