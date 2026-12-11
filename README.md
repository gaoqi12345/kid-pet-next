# 小星星宠物 · Next.js 全栈版

现有 Vite 版本的迁移目标：**Next.js 16 + TypeScript + Drizzle + SQLite + 自建会话登录**。
宠物画布仍然是原来的 PixiJS/three.js 组件，只在浏览器端运行。

## 已实现（第一版纵切）

- 登录：老师 / 家长两种身份
- 多小朋友：老师看全班，家长看自己家
- 首页：宠物 3D 预览、星星、饱食/心情/清洁/精力
- 照顾动作：喂食、洗澡、玩耍、摸摸（每日次数由教师后台配置）
- 成长值：喂食 +3~6、洗澡 +2、玩耍 +3（每次消耗 1 个玩具），100 / 300 升级，服务端持久化
- 每日次数：默认喂食 5 次、洗澡 1 次、玩耍 3 次，按钮上显示剩余次数，服务端强制校验
- 教师管理 `/teacher`：班级本周星星排行、今天未打卡名单、批量给星、行为项配置、重置家长 PIN、每日照顾次数和语音开关
- 进化：雪灵兽 → 幻雪兽，升级弹窗
- 打卡：8 项行为，按行为项自身的每日次数加星，不设每日星星总数上限
- 商店：食物和玩具是消耗品（加背包数量），装饰是一次性拥有；扣星星、阶段锁
- 选宠页：18 个物种 / 39 个形态，幼年体可进化，预览小朋友/大朋友形态
- 换宠物：当前宠物长成大朋友（成长值 300）后才能换；换下来的旧宠物进入 `/pets` 的「备份宠物」，新宠物从幼年体重新养
- 新账号/空家庭登录：提示「还没有小朋友 → 领养一只」，起名、选幼年体
- 宠物列表 `/students`：每个小朋友一张卡，显示当前宠物/阶段/星星，点一下切换
- 摸摸、转圈圈、击个掌：本地动画/音效/说话，不发服务器请求
- 老师/家长切换孩子都不再堆在首页底部
- SQLite 持久化，刷新/重新登录数据还在

完整闭环：

```text
打卡 → 拿星星 → 商店买食物/玩具 → 回家照顾（喂食/洗澡/玩耍）→ 成长值增加 → 100/300 进化
```

## 本地运行

```bash
npm install
npm run db:push     # 开发期直接同步表结构
npm run db:seed     # 种演示数据
npm run dev         # http://localhost:3000
```

演示账号（统一使用 **账号 + 密码** 登录，登录后自动识别并展示所属班级）：

**老师账号（可进 `/teacher` 管理本班成员、发星、配置习惯）**

| 班级 | 姓名 | 账号 | 密码 |
|---|---|---|---|
| 阳光班 | 张老师 | `teacher@example.com` | `teacher123` |
| 月亮班 | 王老师 | `moon@example.com` | `teacher123` |

**班级成员账号（密码统一为 `123456`）**

| 所属班级 | 成员 | 账号 | 密码 | 场景特点 |
|---|---|---|---|---|
| 阳光班 | 朵朵 | `duoduo` | `123456` | 小宝宝（雪灵兽），日常打卡与喂养 |
| 阳光班 | 安安 | `anan` | `123456` | 小朋友（毛毛），二阶段进化 |
| 阳光班 | 豆豆 | `doudou` | `123456` | 大朋友满级（大白鹅）+ 1 只毕业备份宠 |
| 阳光班 | 果果 | `guoguo` | `123456` | 小朋友（春兔），96 星富豪号，测商店购买与摆放 |
| 阳光班 | 小米 | `xiaomi` | `123456` | 小宝宝（小星光），饥饿/清洁低值预警，测照顾恢复 |
| 阳光班 | 甜甜 | `tiantian` | `123456` | 大朋友满级（圣羽兽）+ 2 只毕业备份宠，测回忆馆与切回 |
| 阳光班 | 乐乐 | `newkid` | `123456` | 待领养新成员 1，测首次选宠领养 |
| 阳光班 | 阳阳 | `yangyang` | `123456` | 待领养新成员 2，测首次选宠领养 |
| 月亮班 | 星星 | `xingxing` | `123456` | 小朋友（星光狮·月），测跨班数据隔离 |
| 月亮班 | 糯糯 | `nuonuo` | `123456` | 大朋友满级（恶魔男爵）+ 1 只毕业备份宠 |
| 月亮班 | 可可 | `keke` | `123456` | 小宝宝（小铁机器人），单形态特别伙伴 |
| 月亮班 | 月月 | `yueyue` | `123456` | 月亮班待领养新成员 |

班级成员由老师在 `/teacher` 后台统一创建、编辑、改密与移除。

## 技术结构

```text
src/app/                  Next.js 页面 + API
src/app/api/auth/*        登录/登出/当前会话
src/app/api/bootstrap     孩子列表、行为项、照顾次数、语音开关
src/app/api/children/[id] 孩子完整状态（含宠物成长）
src/app/api/children/[id]/actions
                          feed / wash / play / stroke / trick / checkin / buy / toggleDecor / setModel / seenStage
src/app/api/children/[id]/report
                          近 7 天星星/打卡/行为分布
src/server/auth.ts        JWT + HttpOnly Cookie，bcrypt 密码/PIN
src/server/child.ts       读孩子、惰性衰减、数据打包
src/server/game.ts        服务端权威游戏逻辑（事务）
src/server/db/schema.ts   Drizzle 表结构
src/data/*                宠物注册表、进化链、成长值、商品、行为项
src/pet/GltfPet.tsx       three.js glTF 渲染（客户端）
public/models/gltf        39 个已优化模型 + WebP 贴图
```

## 数据库

SQLite 文件由 `DB_PATH` 指定，默认 `./data/app.db`，开启 WAL。

核心表：`classrooms / users / families / children / pets / pet_archives / habits / checkins / ledger / inventory / owned_items / placed_items / active_days`。

成长进度只存 `pets.growth`：

- `< 100` 小宝宝
- `100 ~ 299` 小朋友
- `>= 300` 大朋友

`pets.seen_stage` 只控制升级弹窗是否已看。

## 部署

### 直接 Node

```bash
npm ci
npm run db:migrate   # 新库建表
npm run db:seed      # 可选：演示数据
npm run build
AUTH_SECRET=... DB_PATH=./data/app.db npm start
```

### Docker

```bash
cp .env.example .env
# 编辑 .env，设置 AUTH_SECRET
docker compose up -d --build
```

- `data/` 挂载为 SQLite 数据目录，备份就复制这个目录；
- `Caddyfile` 默认 80 端口反代，生产换成域名自动 HTTPS；
- 首次启动会执行 `db:migrate` + `db:seed`，seed 是幂等的。

### 3M 带宽

- API 流量很小，3M 够；
- 首屏大头是模型/贴图，20 人同时首次打开会慢；
- 先靠局域网/缓存；不够再把 `public/models` 放 CDN。

## 下一步

- 教师端新建家庭账号（家庭码 + PIN）
- 家长后台（导出、改名）
- Live2D 组件接入（当前 3 只 Live2D 显示占位）
- 旧 `kid-pet-v1` localStorage 导入接口
- PWA / 离线队列

## 登录 Cookie

内网 HTTP 直接访问时 `COOKIE_SECURE=false`；上了 HTTPS（域名 + Caddy / Nginx）后改成 `COOKIE_SECURE=true`，否则 Cookie 不会带 Secure 标记。

## 素材与版权声明

- 本项目 `public/models/` 目录下的 3D 模型与贴图均来自网络免费可用资源（具体来源与作者署名见 `src/data/pets.ts` 中的 `credit` 字段）。
- 本项目仅用于个人学习与幼儿园非营利习惯养成演示，**不作任何商业用途**。
- 如相关素材涉及版权或侵权问题，请提交 Issue 或联系仓库作者，确认后将第一时间删除相关文件。
