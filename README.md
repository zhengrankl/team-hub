# 团队管理系统 · 本地部署版

可独立部署在内网服务器或本机的完整版本：**Node.js 原生 HTTP 服务 + 静态前端 + JSON 文件存储**，零第三方依赖，无需安装 `node_modules`，无需数据库。

包含六大模块：组织定位（树状图 / 部门与团队）、业务范围与协同关系示意图、项目 TopN 风险、公共事务（含点赞、留言墙与按季度统计）、年度工作规划、组织氛围（风采 / 荣誉榜 / 团建总结），支持全部增删改查与 JSON 导入导出；采用**本地账号登录 + 服务器本地文件存储**，数据不出内网。

---

## 1. 目录结构

```
.
├── server.js              # 服务端：静态托管 + 登录鉴权 + 表数据 REST 接口 + JSON 文件持久化
├── public/                # 前端静态资源
│   ├── index.html
│   ├── styles.css
│   ├── seed.js            # 演示数据
│   ├── local-api.js       # 前端数据适配层（对接 /api）
│   └── app.js             # 业务逻辑
├── data/                  # 运行期数据目录，首次启动生成 db.json
├── deploy/
│   ├── team-hub.service   # systemd 服务单元示例
│   └── nginx.conf         # Nginx 反向代理示例
├── docs/                  # 需求规格说明书（.docx / .html）
├── Dockerfile
├── docker-compose.yml
├── package.json
└── README.md
```

## 2. 环境要求

- Node.js **>= 16**（推荐 18 / 20 LTS）
- 无需 `npm install`，无任何第三方依赖

检查版本：`node -v`

## 3. 快速开始

```bash
node server.js          # 或 npm start
```

启动后终端会打印访问地址与数据文件路径：

- 本机访问：`http://localhost:8080`
- 局域网访问：`http://<服务器IP>:8080`

**默认账号**：`admin` / `admin123`（首次启动自动创建，登录后点击右上角用户名可修改密码）。首次登录某个账号时会自动写入一套演示数据。

## 4. 账号管理

| 操作 | 方式 |
|---|---|
| 修改密码 | 登录后点击右上角用户名 |
| 新增账号 | `node server.js --add-user <用户名> <密码> [姓名]`，如 `node server.js --add-user zhangsan Passw0rd! 张三` |
| 重置密码 | `node server.js --reset-password <用户名> <新密码>` |
| 查看账号 | `node server.js --list-users` |

> 服务运行期间执行 `--add-user` / `--reset-password` **无需重启**：服务端检测到数据文件变化会自动重新加载并立即生效（新增账号可直接登录，重置密码会同时使该账号已有会话失效）。

> 每个账号的数据按 `owner_id` 完全隔离（各自一套部门/目标/项目数据）。如需多人维护同一份数据，可共用同一账号登录内网服务；当前权限模型为账号级隔离，未实现按角色的分级授权（见第 10 节）。

## 5. 数据存储、备份与恢复

- 全部业务数据保存在 `data/db.json`（9 张表：`depts`、`businesses`、`collaborations`、`goals`、`risks`、`affairs`、`affair_likes`、`culture`、`settings`）。
- **备份**：直接复制 `data/db.json`，或在页面右上角点击「导出」下载 JSON。
- **恢复**：停止服务后替换 `data/db.json` 再启动；或在页面「导入」JSON（覆盖当前账号数据）。
- **重置**：页面右上角「重置」可恢复演示数据；停止服务并删除 `data/db.json` 后重启会回到空库（重新创建默认管理员）。

## 6. 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `8080` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址；配合 Nginx 反代时建议 `127.0.0.1` |
| `DATA_DIR` | `./data` | 数据目录 |
| `ADMIN_USER` | `admin` | 首次启动创建的默认管理员用户名 |
| `ADMIN_PASSWORD` | `admin123` | 默认管理员密码（建议首次启动前改为强密码） |
| `ADMIN_NAME` | `系统管理员` | 默认管理员显示名 |
| `SESSION_TTL_HOURS` | `168` | 登录有效期（小时），默认 7 天 |
| `MAX_BODY_MB` | `20` | 单次请求体上限（MB），影响图片等大字段 |

示例：`PORT=8090 ADMIN_PASSWORD='Str0ng#Pass' node server.js`

## 7. 部署方式

### 方式一：直接运行（适用于已装 Node 的服务器）

把本目录拷到服务器（如 `/opt/team-hub`），执行 `node server.js` 即可。需要长期运行请用下面的 systemd。

### 方式二：systemd 托管（Linux 推荐）

```bash
sudo mkdir -p /opt/team-hub
sudo cp -r ./* /opt/team-hub/               # 在项目根目录内执行

# 如果 node 不在 /usr/bin/node（如 nvm 安装），先 which node 再修改 unit 里的 ExecStart
sudo cp deploy/team-hub.service /etc/systemd/system/team-hub.service
sudo systemctl daemon-reload
sudo systemctl enable --now team-hub
sudo systemctl status team-hub
sudo journalctl -u team-hub -f               # 查看日志
```

若以普通用户运行，在 unit 的 `[Service]` 中增加 `User=你的用户名`，并确保 `data/` 目录对该用户可写。

### 方式三：Docker / Docker Compose

```bash
# Docker Compose（推荐，数据挂载到 ./data）
docker compose up -d --build

# 或直接 docker run
docker build -t team-hub:1.0.0 .
docker run -d --name team-hub -p 8080:8080 \
  -v "$(pwd)/data:/data" \
  -e ADMIN_PASSWORD='Str0ng#Pass' \
  team-hub:1.0.0
```

容器内数据目录为 `/data`，已挂载到宿主机 `./data`，重建容器数据不丢。镜像内置 `GET /api/health` 健康检查。

### 方式四：Nginx 反向代理 + HTTPS（对外访问推荐）

1. 启动服务时设置 `HOST=127.0.0.1`，只允许本机访问 8080；
2. 复制 `deploy/nginx.conf` 到 `/etc/nginx/conf.d/team-hub.conf`，替换 `server_name`；
3. `sudo nginx -t && sudo nginx -s reload`；
4. 如需 HTTPS，用 `certbot --nginx -d team-hub.example.com` 申请证书即可。

## 8. 端口与防火墙

- 修改端口：`PORT=8090 node server.js`
- firewalld：`sudo firewall-cmd --add-port=8080/tcp --permanent && sudo firewall-cmd --reload`
- ufw：`sudo ufw allow 8080/tcp`
- 云主机还需在安全组中放行对应端口。

## 9. 接口一览

除登录与健康检查外，所有接口都需要请求头 `Authorization: Bearer <token>`。

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/api/health` | 健康检查 |
| `POST` | `/api/auth/login` | 登录，返回 `token` 与 `user` |
| `POST` | `/api/auth/logout` | 退出登录（会话失效） |
| `GET` | `/api/auth/session` | 获取当前登录用户 |
| `POST` | `/api/auth/password` | 修改密码 |
| `GET` | `/api/tables/:table` | 查询当前账号该表全部记录 |
| `POST` | `/api/tables/:table` | 新增记录，返回入库后的记录（含 id） |
| `PATCH` | `/api/tables/:table/:id` | 更新记录（忽略 id / owner_id / created_at） |
| `DELETE` | `/api/tables/:table/:id` | 删除记录 |

`:table` 取值：`depts`、`businesses`、`collaborations`、`goals`、`risks`、`affairs`、`affair_likes`、`culture`、`settings`。

### 公共事务点赞说明

- 点赞数据存于 `affair_likes` 表，字段：`affair_id`、`user_name`（点赞人）、`message`（留言，最多 100 字）、`date`、`year`、`quarter`（按点赞日期自动归属 Q1–Q4）。
- 同一事务下同一姓名只保留一条点赞，重复提交视为修改；可在明细中取消。
- 点赞人默认当前登录账号显示名，可改为他人姓名以代录线下点赞；本地点赞数据仍按账号隔离。
- 「公共事务 → 按季度统计」按年/季度筛选，提供点赞数、参与人数、留言条数、最受欢迎事务、Q1–Q4 柱状图、事务 × 季度交叉表与明细。

## 10. 安全建议

1. 首次启动后立即修改 `admin` 密码；或在首次启动前用 `ADMIN_PASSWORD` 指定强密码。
2. 密码使用 `scrypt` 加盐哈希存储，登录会话 7 天过期，修改密码后其他设备会话自动失效。
3. 面向内网使用；公网访问请加 Nginx + HTTPS，并限制来源 IP。
4. 定期备份 `data/db.json`。
5. 当前权限模型为「账号级数据隔离」，未实现需求文档中的部门负责人/责任人分级 RBAC（属二期内容）。

## 11. 需求文档

- `docs/需求规格说明书.html`：评审用 PRD（含六大模块范围、数据模型与权限说明），浏览器直接打开即可查看。
- 同内容的 Word 版（`团队管理系统_需求规格说明书_v1.0.docx`）随本地发布包提供。

## 12. 常见问题

| 现象 | 处理 |
|---|---|
| 启动提示端口被占用 | `PORT=8090 node server.js` 换端口 |
| 登录提示「无法连接本地服务」 | 确认 `node server.js` 仍在运行，访问地址和端口正确 |
| 页面改了但浏览器没变化 | 强制刷新（Ctrl / Cmd + Shift + R），静态资源已设置 `no-cache` |
| systemd 启动失败 | `journalctl -u team-hub -n 50` 查看日志；常见原因是 `ExecStart` 的 node 路径不对或 `data/` 无写权限 |
| 忘记管理员密码 | `node server.js --reset-password admin 新密码` |
