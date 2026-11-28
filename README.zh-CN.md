# 安心芽（`anxinya`）

[English](./README.md) | 简体中文

面向 0–12 月龄新手家庭的本地优先原生微信小程序 MVP，涵盖宝宝日常照护记录、WHO 生长曲线与儿保疫苗追踪、妈妈分阶段月子餐营养管理，以及母婴物资库存登记。

**定位与架构边界**：直接基于原生微信小程序架构（`miniprogramRoot: "miniprogram/"`）运行，采用分片事务化本地存储（`wx.setStorageSync` 与本地持久化媒体文件），MVP 阶段无需额外部署后端服务，无社区信息流干扰、无开屏广告与卖货商城噪音。

## 快速开始

### 1. 在微信开发者工具中直接打开使用

1. 打开 **微信开发者工具**（`/Applications/wechatwebdevtools.app`）并使用微信扫码登录。
2. 点击 **导入项目**，目录选择本仓库根目录（`.`）。
3. 本地体验可直接保留默认的 `touristappid`；如需在手机微信上真机预览或上传体验版，请将 [project.config.json](./project.config.json) 与 [project.private.config.json](./project.private.config.json) 中的 `"appid"` 替换为你注册的小程序 AppID，点击工具栏 **预览** 扫码即可在手机微信中使用。

### 2. 运行本地自动化验证

需安装 Node.js `>=20`：

```bash
npm install
npm run verify
```

## 核心功能与命令

### 四大业务模块

| 页签 | 页面入口 | 核心交互控件与联动能力 |
| --- | --- | --- |
| 日常记录 | [miniprogram/pages/home/index.js](./miniprogram/pages/home/index.js) | 亲喂左右双秒表与补记滑块、瓶喂毫升滑块/步进器及配方奶库存自动扣减回退、排便 7 色圆点（含灰白陶土便胆道闭锁与暗红果冻便预警）及照片毛玻璃隐私开关、湿尿片计数、洗澡水温与日常护理标签、睡眠计时器、打针疫苗/体温（含 `<3月龄 ≥38℃` 急诊强提示）/补剂打卡、身长/体重/头围步进录入、自然语言速记，以及「标准模式 / 长辈大字版」一键切换 |
| 趋势儿保 | [miniprogram/pages/trends/index.js](./miniprogram/pages/trends/index.js) | 今日 24 小时分布条、7 日柱状图、按性别区分的 WHO `P3`/`P50`/`P97` 生长发育曲线（`Canvas 2D` 与矢量双渲染，支持早产纠正月龄切换）、0–12 月龄疫苗接种核对本，以及儿科问诊一页纸摘要卡一键复制 |
| 月子餐 | [miniprogram/pages/meals/index.js](./miniprogram/pages/meals/index.js) | 顺产/剖宫产切换、产后 4 阶段饮食宜忌标签、`-200ml` / `+200ml` 温水打卡杯、一日六餐拍照与食材标签点选（支持自定义食材与妈妈状态标记）、蛋白质/铁/钙/膳食纤维动态重算，以及 48 小时内母乳饮食与宝宝粘液血丝便/湿疹交叉关联提示 |
| 物品登记 | [miniprogram/pages/inventory/index.js](./miniprogram/pages/inventory/index.js) | 品类筛选与搜索、常用母婴品牌一键预设、电商商品链接/口令智能解析、奶粉开罐 28 天保质倒计时、结合宝宝最新体重的纸尿裤尺码升级提醒、`-1` 消耗 / `+` 补货按钮，以及购买链接一键复制 |

### 命令行脚本与环境变量

| 命令 | 说明 |
| --- | --- |
| `npm run verify` | 依次执行 `npm run check:mp` 与 `npm test` 全量校验 |
| `npm run check:mp` | 通过 [scripts/check-mp.mjs](./scripts/check-mp.mjs) 校验小程序配置、页面与组件注册、WXML/WXSS 语法、事件处理函数绑定、`< 2 MiB` 主包体积红线，并调用微信官方 `wcc`/`wcsc` 编译器实测编译 |
| `npm test` | 使用 `node --test` 运行全部 39 项运行时交互与异常恢复测试 |
| `npm run devtools:open` | 通过 CLI 自动在微信开发者工具中打开本项目（[scripts/devtools.mjs](./scripts/devtools.mjs)） |
| `npm run devtools:e2e` | 通过 `miniprogram-automator` 连接微信开发者工具执行 4 个页面与 8 个记录抽屉的真机模拟器 E2E 自动化测试 |

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `WECHAT_DEVTOOLS_CLI` | `/Applications/wechatwebdevtools.app/Contents/MacOS/cli` | 自定义微信开发者工具 `cli` 可执行文件路径 |
| `WECHAT_DEVTOOLS_AUTO_PORT` | `9421` | `npm run devtools:e2e` 连接模拟器所使用的自动化 WebSocket 端口 |

## 目录结构

```text
.
├── project.config.json            # 微信小程序项目配置（miniprogramRoot: miniprogram/）
├── project.private.config.json    # 本地开发者工具编译设置
├── package.json                   # 验证与自动化脚本（不计入小程序上传包体积）
├── miniprogram/                   # 小程序发布源码目录（总计约 288 KB）
│   ├── app.js                     # 应用生命周期与全局状态初始化
│   ├── app.json                   # WebView 渲染器、页面路由、全局组件与自定义 tabBar 配置
│   ├── app.wxss                   # 鼠尾草绿与暖米色视觉变量及长辈大字模式样式
│   ├── custom-tab-bar/            # 四页签 + 居中凸起「+」速记按钮自定义导航栏
│   ├── assets/                    # 本地矢量插画与示例 WebP 图片资源
│   ├── components/                # baby-header、bottom-sheet、logger-form、number-control、choice-group、quick-entry、record-list
│   ├── pages/                     # home、trends、meals、inventory 四大主页面
│   ├── templates/                 # 共享 WXML 模板（journal.wxml）
│   └── utils/                     # 纯领域逻辑模块（store、storage、records、timers、inventory、nutrition、who、vaccines、voice-parser）
├── scripts/
│   ├── check-mp.mjs               # 结构完整性、AST、主包体积与官方 WCC/WCSC 编译审计
│   └── devtools.mjs               # 微信开发者工具 CLI 启动与 miniprogram-automator E2E 脚本
└── tests/                         # Node 自动化测试套件与小程序运行时模拟器
```

## 开发者联调与上线准备

<details>
<summary>开启微信开发者工具自动化端口与正式发布配置</summary>

1. **开启服务端口（用于运行 `npm run devtools:open` 与 `npm run devtools:e2e`）**：
   - 打开 `微信开发者工具`（`/Applications/wechatwebdevtools.app`）并微信扫码登录。
   - 依次进入 **设置 -> 安全设置**，将 **服务端口** 设为 **开启**。
   - 在终端执行 `npm run devtools:e2e` 即可自动驱动 IDE 完成全页面与抽屉交互回归。
2. **正式 AppID 与用户隐私保护指引配置**：
   - 将 [project.config.json](./project.config.json) 和 [project.private.config.json](./project.private.config.json) 中的 `"touristappid"` 替换为正式小程序 AppID。
   - 提交微信审核前，请在微信公众平台后台「用户隐私保护指引」中声明相册/相机（`wx.chooseMedia`）、麦克风（`wx.getRecorderManager`）及剪贴板（`wx.setClipboardData`）权限用途。

</details>
