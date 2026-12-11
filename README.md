# 小星星宠物（kid-pet-next）

面向幼儿园小朋友的好习惯养成与 3D 虚拟宠物互动全栈应用，基于 **Next.js 16 + React 19 + TypeScript + Three.js + Drizzle ORM + SQLite** 构建。

```text
习惯打卡 → 获得星星 → 商店购买食物/玩具/装饰 → 照顾宠物（喂食/洗澡/玩耍）→ 成长进化（100 / 300）→ 毕业收藏 & 领养新伙伴
```

## 核心功能

- **统一账号密码登录**：支持老师与班级成员同一入口登录，登录后自动识别并展示所属班级。
- **3D 宠物互动与 4 维状态联动**：基于 Three.js（Meshopt `.glb` + WebP 贴图）渲染宠物；饱食、心情、清洁、精力随时间与互动动态变化，状态良好时照顾可触发额外成长加成。
- **成长进化与备份回忆馆**：成长值达到 `100`（小朋友）和 `300`（大朋友）时触发升级与形态进化；成年后可收藏进「备份宠物」并领养新幼年体，随时在 3D 回忆馆重逢互动或请老朋友回来陪伴。
- **习惯打卡与近 7 天周报**：按行为项每日次数打卡赢星星；周报展示近 7 天星星趋势、打卡次数、老师奖励与行为分布。
- **商店与房间装饰**：食物与玩具为消耗品，房间装饰按历史最高养成阶段永久解锁，购买后可自由摆放/收起。
- **教师管理后台（`/teacher`）**：
  - 班级近 7 天星星排行、今日未打卡名单；
  - 批量发星 / 扣回与发星流水一键撤回；
  - 班级成员统一维护（新增成员账号密码、改名换头像、改账号、重置密码、移除成员）；
  - 班级行为项增删改、每日照顾次数上限与语音播报开关。

## 本地运行

```bash
npm install
npm run db:push     # 同步 SQLite 表结构
npm run db:seed     # 初始化演示数据（2 个班级 + 测试账号）
npm run dev         # http://localhost:3000
```

常用脚本：

```bash
npm run typecheck   # TypeScript 类型检查
npm test            # 运行核心游戏规则与限流单元测试
npm run db:backup   # SQLite WAL 安全在线热备
```

## 测试账号

统一使用 **账号 + 密码** 登录，登录后自动识别所属班级：

**老师账号（进入 `/teacher` 维护本班成员与设置）**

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
| 阳光班 | 果果 | `guoguo` | `123456` | 小朋友（春兔），96 星，测商店购买与摆放 |
| 阳光班 | 小米 | `xiaomi` | `123456` | 小宝宝（小星光），饥饿/清洁偏低状态 |
| 阳光班 | 甜甜 | `tiantian` | `123456` | 大朋友满级（圣羽兽）+ 2 只毕业备份宠 |
| 阳光班 | 乐乐 | `newkid` | `123456` | 待领养新成员 1，测首次选宠领养 |
| 阳光班 | 阳阳 | `yangyang` | `123456` | 待领养新成员 2，测首次选宠领养 |
| 月亮班 | 星星 | `xingxing` | `123456` | 小朋友（星光狮·月），测多班数据隔离 |
| 月亮班 | 糯糯 | `nuonuo` | `123456` | 大朋友满级（恶魔男爵）+ 1 只毕业备份宠 |
| 月亮班 | 可可 | `keke` | `123456` | 小宝宝（小铁机器人），单形态特别伙伴 |
| 月亮班 | 月月 | `yueyue` | `123456` | 月亮班待领养新成员 |

## 项目结构

```text
src/app/                         Next.js 页面与 Route Handlers
src/app/api/auth/*               登录 / 登出 / 当前会话
src/app/api/bootstrap            班级信息、成员列表、行为项与配置
src/app/api/children/[id]        孩子完整状态（含宠物成长与背包）
src/app/api/children/[id]/actions
                                 feed / wash / play / checkin / buy / toggleDecor / setModel / restoreArchive / seenStage
src/app/api/children/[id]/report 近 7 天星星与行为分布
src/app/api/teacher/*            班级概览、批量发星扣回、成员维护、行为项与设置
src/server/auth.ts               JWT + HttpOnly Cookie，bcrypt 密码校验
src/server/child.ts              状态计算、权限校验与数据聚合
src/server/game.ts               服务端权威游戏逻辑（SQLite 事务）
src/server/db/schema.ts          Drizzle 表结构定义
src/data/*                       宠物模型注册表、进化链、成长值、商品、默认行为项
src/pet/GltfPet.tsx              Three.js glTF 渲染器（客户端）
public/models/gltf/              41 个 Meshopt glTF 模型 + WebP 贴图
drizzle/                         数据库结构迁移 SQL
scripts/backup-db.mjs            SQLite 在线热备脚本
```

## 数据库

SQLite 文件由环境变量 `DB_PATH` 指定（默认 `./data/app.db`，启用 WAL 模式）。

核心表：`classrooms / users / families / children / pets / pet_archives / habits / checkins / ledger / inventory / owned_items / placed_items / active_days / daily_actions`。

## 部署

### Node 直接运行

```bash
npm ci
npm run db:migrate
npm run db:seed      # 可选：写入演示数据
npm run build
AUTH_SECRET=<随机密钥> DB_PATH=./data/app.db npm start
```

### Docker Compose

```bash
cp .env.example .env
# 编辑 .env，设置 AUTH_SECRET（可选设置 SEED_DEMO=true 写入演示数据）
docker compose up -d --build
```

- SQLite 数据持久化在 `./data` 目录，建议使用 `npm run db:backup` 做在线热备。

## 素材与版权声明

- 本项目 `public/models/` 目录下的 3D 模型与贴图均来自网络免费可用资源（具体来源与作者署名见 `src/data/pets.ts` 中的 `credit` 字段）。
- 本项目仅用于个人学习与幼儿园非营利习惯养成演示，**不作任何商业用途**。
- 如相关素材涉及版权或侵权问题，请提交 Issue 或联系仓库作者，确认后将第一时间删除相关文件。
