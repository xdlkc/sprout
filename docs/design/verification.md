# 浏览器截图与复测清单

[设计决策与规范](README.md) · [八屏总览](screens/overview.jpg)

## 已检查的页面

### 成长手记的照片加载复测

用虚构档案写入一条四图手记和一条纯文字手记。模拟服务暂时不返回图片链接，旧版[日记流提示原图未迁入](screens/album-before-unsigned.png)，[照片墙却漏掉整个月份](screens/album-before-grid.png)。这条提示只能说明当时没有取得可用地址。未能在同一份数据、同一时刻复现真机反馈中照片墙能显示同组四张图而日记流全部缺图的情况。

| 复测 | 时间线 | 照片墙 |
| --- | --- | --- |
| 暂时取不到第二张，点第三张仍预览第三张 | ![时间线留下第二格](screens/album-retry-mixed-feed.png) | ![照片墙留下第二格](screens/album-retry-mixed.png) |
| 恢复链接后点第二格重试，四张按原顺序出现 | ![时间线恢复](screens/album-retry-restored.png) | ![照片墙恢复](screens/album-retry-grid.png) |

以仓库内四张餐食图片代替家庭照片。用 WCC/WCSC 编译，在无头 Chrome 点击两个视图的每一张图，核对交给微信预览接口的地址和顺序。19 个检查点覆盖 320、360、375、390、430 像素和两档字号，共 190 次，未发现横向溢出。另见[夜间大字详情](screens/album-retry-detail.png)。[交互测试](../../tests/moments.test.mjs)覆盖临时链接过期、部分恢复、图片加载失败、草稿和档案切换。未连接真实家庭，原生图片解码与预览仍需在微信真机验证。

### 今天的固定页头

在 390 × 844 的同一个虚构档案里，旧版从「宝宝」点到「妈妈」，标签上边缘从第 107 像素移到第 151 像素，日期与「问芽芽」换到标签上方。「爸爸」也有同样的位移。三者都不改变登录身份，分工与交班也已有家庭入口。现在「今天」按当前档案展示，资料归属仍由实际登录人和所选档案决定。

| 旧版点宝宝 | 旧版点妈妈 | 现在的今天 |
| --- | --- | --- |
| ![宝宝标签](screens/today-old-baby.png) | ![妈妈标签](screens/today-old-mother.png) | ![今天首页](screens/today-unified-home.png) |

点击[中央加号](screens/today-unified-quick.png)打开恢复感受并关闭。切至昨天，从「更多…」进入[我的饮水](screens/today-unified-water.png)，确认表单沿用所选日期。返回今天、开关[夜间大字](screens/today-unified-night-big.png)、切换到家庭再回来。390 像素宽时，日期栏和「问芽芽」的上边缘保持在第 103 像素。对比 320 和 390 两种宽度、两档字号下的首页，关闭个人记录和从家庭返回后，顶部 150 像素与进入前逐像素一致。

[孕期本人](screens/today-unified-preg.png)可直接记就诊问题、打开家庭分工并返回。[家人](screens/today-unified-shared.png)有准备任务和待产包入口。[关爱视角](screens/today-unified-viewer.png)只读。私密记录的保存、按日期回看与切换成员由[自动化测试](../../tests/design.test.mjs)覆盖。

用 WCC 和 WCSC 编译并在无头 Chrome 中连接实际事件处理函数。15 个检查点分别在 320、360、375、390、430 像素宽度及两档字号下运行，共 150 次，未发现页面和受测容器横向溢出。使用模拟时钟和微信接口，仍需在微信真机核对系统胶囊、安全区与软键盘。

### 日常照护体验审查

[查看实际操作、修改前后截图及复测结果](care-review.md)。此轮保留旧版页头供历史对照，最新首页见上方复测。

### 首页和档案复测

使用 Product Design 的界面审查流程，从录入一条记录、切换同名档案和回看历史日期三个任务检查布局。保留现有微信原生组件和日夜配色，改动集中在共享模板和样式，无需引入额外组件库。下面的截图使用虚构家庭。

| 观察与决策 | 修改前 | 修改后 |
| --- | --- | --- |
| 1. 回看历史日期时「回今天」挤掉了提问入口。日期和提问各自保留位置 | ![回看时只有回今天](screens/layout-previous-before.png) | ![回今天和问芽芽并存](screens/layout-previous.png) |
| 2. 孕期和宝宝行格式不同，新增操作散在两处。用阶段、日期、当前标记区分同名档案，底部并排新增 | ![分散的档案操作](screens/layout-switcher-before.png) | ![统一的档案行和并排按钮](screens/layout-switcher.png) |
| 3. 快速记录的图标和留白占用过多高度。缩小图标和间隔，保留整格可点区域和底部留白 | ![原快速记录](screens/layout-preg-quick-before.png) | ![调整后的快速记录](screens/layout-preg-quick.png) |

[孕期今天](screens/layout-pregnancy.png) · [打开芽芽](screens/layout-preg-chat.png) · [关爱视角](screens/layout-preg-view.png) · [家庭未开通](screens/layout-preg-locked.png) · [个人关闭](screens/layout-preg-off.png) · [320px 夜间大字多档案](screens/layout-many-night-big320.png)

- 用 WCC、WCSC 编译模板和样式，在无头 Chrome 检查 8 个页面的 53 种状态。宽度取 320、360、375、390、430px，各跑常规和大字两档，共 530 组。场景包括日夜模式、回看日期、长名字、多档案和授权差异。
- 检查整页宽度、非空内容、图片加载、日期与档案行等关键容器内部溢出，并核对提问、编辑、创建、记录格子、底栏和输入区主要按钮的最小高度。再次手动查看代表性截图，尤其检查「返回」「回今天」和权限提示同屏的布局。
- 将浏览器点击连接到编译模板的事件，点顶部名字，选同名孕期，打开芽芽，返回，再切回宝宝并打开芽芽。两次会话目标均与所选阶段一致。[交互测试](../../tests/yaya-entry.test.mjs)另查历史日期、草稿隔离、个人关闭、关爱权限和新增表单。
- 浏览器使用模拟微信运行环境。真机发布前复查系统胶囊、安全区、软键盘和动态字号。

### 芽芽查产检复测

[产检详情](screens/report-detail.png) · [选择与对比](screens/report-compare-visits.png) · [未匹配](screens/report-missing.png) · [320 像素夜间大字](screens/report-trial-night-big320.png) · [模拟回复](screens/report-answer.png) · [核对来源](screens/report-source.png)

在无头 Chrome 检查 13 个状态，每个状态覆盖 320、390 像素和两档字号，共 52 组。检查横向溢出、图片和交互区域。用虚构档案将浏览器点击连接到编译后的 WXML 事件，从详情选中一份再加选另一份。模拟模型接收两张图，点击回答来源和原图，预览触发一次，产检记录数保持两条。

[自动化测试](../../tests/visit-review.test.mjs)覆盖日期重叠、缺失、改动与删除、图片顺序、缺图、复查原件、关闭附图、档案切换、陪诊人、撤销授权、关爱视角、历史开关和明文连接提示。使用模拟原图和模型回复，未经微信真机、线上图片识别准确性或医疗效果验证。明文网关只用虚构资料测试。

### 孕周产检提醒复测

[首页](screens/prenatal-home.jpg) · [建册](screens/prenatal-register.jpg) · [计划](screens/prenatal-plan.jpg) · [NT](screens/prenatal-nt.jpg) · [孕中期](screens/prenatal-mid.jpg) · [孕晚期](screens/prenatal-term.jpg) · [预产期后](screens/prenatal-past.jpg) · [夜间](screens/prenatal-night.jpg) · [小屏大字](screens/prenatal-plan-big320.jpg)

[记录预约](screens/prenatal-booking.jpg) · [已安排](screens/prenatal-booked.jpg) · [下次产检](screens/prenatal-next.jpg) · [日历参考](screens/prenatal-calendar.jpg)

用虚构档案和独立 WCC/WCSC 编译产物，在无头 Chrome 检查 23 个场景，覆盖 320、390 像素及两档字号，共 92 组。检查横向溢出、图片和按钮尺寸。点击首页提醒、展开 11 项、收起、记录早孕 B 超、再次打开并归档。确认前记录数为零，保存后为一，归档后仍为一。

[自动测试](../../tests/prenatal.test.mjs)检查跨年、闰日、窗口重叠、校正预产期、已有预约不移动、删除、重启、家人权限和孕期归档。微信真机仍需复测滑动与安全区。未对接医院挂号或微信消息。

### 预产期复测

[直接填写](screens/due.jpg) · [勾选展开日历](screens/due-calendar.jpg) · [26 天](screens/due-short.jpg) · [28 天](screens/due-lmp.jpg) · [30 天](screens/due-long.jpg) · [夜间](screens/due-lmp-night.jpg) · [320 像素夜间大字校正](screens/due-correction-night-big320.jpg)

用虚构档案检查首次建档、新增孕期、校正、周期上下限和夜间预览等 16 个场景。WCC/WCSC 编译结果在无头 Chrome 的 320、390 像素宽度各用标准和大字渲染，共 64 组。未发现图片缺失或横向溢出。加减按钮至少 44 像素，校正前后位置稳定。

浏览器点选 2026 年 12 月 3 日为末次月经第一天，基准日为 12 月 24 日。周期依次从 28 调整到 29、30、29、30 天，预产期从 2027 年 9 月 9 日变为 9 月 11 日，孕周从 3 周 0 天变为 2 周 5 天。保存前未建档，保存后读回 9 月 11 日。

[建档测试](../../tests/onboarding.test.mjs)核对首次选择、连续增减、保存后首页与日历一致、重启后不单独保存末次月经日期及周期。[孕期测试](../../tests/care.test.mjs)覆盖长短周期、闰日、无效日期、未来日期、切换手动和自动、校正冲突与已记日期。微信真机仍需复测滚动、键盘和安全区。

### 食物库复测

[三屏概览](screens/food-overview.jpg) · [水果、玉米与月子汤饮](screens/food-photos.jpg) · [食物库测试](../../tests/food-book.test.mjs)

| 场景 | 浏览器截图 |
| --- | --- |
| 记饮食 | [常用入口](screens/meal-log.jpg) · [夜间最近食物](screens/food-recent-night.jpg) · [饮食记录](screens/food-history.jpg) · [共享餐单](screens/food-shared.jpg) |
| 选择 | [列表](screens/food-library.jpg) · [模拟米饭缩略图加载失败](screens/food-fallback.jpg) · [连续加选](screens/food-selected.jpg) · [大字](screens/food-selected-big.jpg) · [夜间](screens/food-library-night.jpg) · [份量](screens/food-portion.jpg) · [核对](screens/food-review.jpg) |
| 分类和搜索 | [主食](screens/food-grain.jpg) · [水果](screens/food-fruit.jpg) · [同名与相关结果](screens/food-search.jpg) · [水饺](screens/food-long.jpg) · [没有结果](screens/food-notfound.jpg) |
| 不同食物 | [饮品](screens/food-drinks.jpg) · [玉米](screens/food-corn.jpg) · [粥](screens/food-soup.jpg) · [肉禽](screens/food-meat.jpg) · [点心](screens/food-treats.jpg) · [家庭已选](screens/food-tray.jpg) |
| 我的食物 | [空白](screens/food-empty.jpg) · [新建](screens/food-custom.jpg) · [已入库](screens/food-mine.jpg) · [编辑](screens/food-edit.jpg) · [320 像素长名称大字](screens/food-long-name-big320.jpg) |

用独立 WCC/WCSC 和测试运行时生成 47 个场景，在无头 Chrome 的 320、390 像素视口中分别检查标准和大字模式。188 组页面均有正文，图片加载成功，页面、抽屉和列表内容无横向溢出。分类栏可横滑。

预览服务不提供食物图片文件。浏览器按 2,254 个名称逐项加载内置 JPEG，核对每项的原始尺寸、方形比例和 52 像素展示尺寸。另用独立解码器检查 933 张不同的示意图，均能解码且有可见内容。覆盖率不能代替品种和做法核对。

iPhone 反馈「常用」左侧整列空白，显式打包图集后仍收到同样的截图。截图无法确定体验版版本、解码状态或裁切表现。现已移除图集路径和运行时裁切。逐一检查米饭、水煮蛋、纯牛奶、全麦面包、鸡胸肉、苹果、西兰花。模拟米饭加载报错，仅米饭切换为备用插画，另外六张图不变，加选仍生效。仍需在 iOS 和 Android 微信中核对体验版版本号，冷启动复测常用、翻页、份量编辑及家庭餐单。

将浏览器点击连接到实际页面处理函数。从家庭页打开记饮食，先后点米饭和水煮蛋的加号，合计 273 千卡。点米饭改半碗，返回列表后合计 176 千卡。点核对和保存，重新读取当天总计为 176 千卡。照片权限、真实键盘、微信存储配额和系统滚动手势仍需真机复测。

### 全应用截图

截图使用虚构本地档案，家庭码由测试运行时生成。单屏截图为 390 × 844 CSS 像素，节律预测图滚动到对应区块，点链接可看原图。屏幕上部为微信状态栏和胶囊留出空间。

| 路由 | 实测画面 |
| --- | --- |
| home | [欢迎](screens/welcome.jpg) · [预产期](screens/due.jpg) · [空白手记](screens/empty.jpg) · [今天](screens/home.jpg) · [大字](screens/home-big.jpg) · [夜间](screens/night.jpg) · [关爱视角](screens/viewer.jpg) · [夜间空相册](screens/viewer-empty-night.jpg) |
| home 的日常操作 | [按类型记](screens/quick.jpg) · [语音与文字](screens/voice.jpg) · [瓶喂](screens/bottle.jpg) · [夜间瓶喂](screens/bottle-night.jpg) · [夜间快记](screens/quick-night.jpg) · [吸奶汇总](screens/pump-night.jpg) · [预测详情](screens/forecast.jpg) |
| home 的孕期操作 | [孕期](screens/pregnancy.jpg) · [夜间孕期](screens/pregnancy-night.jpg) · [记饮食](screens/meal-log.jpg) |
| nursing | [未开始](screens/nursing.jpg) · [进行中](screens/nursing-live.jpg) |
| trends | [日历](screens/trends.jpg) · [夜间日历](screens/calendar-night.jpg) · [近七天](screens/chart.jpg) · [夜间趋势](screens/chart-night.jpg) · [夜间节律预测](screens/rhythm-night.jpg) · [大字](screens/chart-big.jpg) · [全月](screens/monthly.jpg) · [生长曲线](screens/growth.jpg) · [夜间生长曲线](screens/growth-night.jpg) · [手记](screens/journal.jpg) |
| meals | [分工与交班](screens/meals.jpg) · [饮食与运动](screens/food.jpg) · [家庭物品](screens/supplies.jpg) |
| inventory | [物品登记](screens/inventory.jpg) |
| moments | [空相册](screens/album-empty.jpg) · [成长手记](screens/moments.jpg) |
| mine | [档案](screens/mine.jpg) · [大字](screens/mine-big.jpg) · [成员](screens/members.jpg) · [偏好](screens/settings.jpg) |
| agent | [芽芽助手](screens/agent.jpg) · [大字](screens/agent-big.jpg) · [夜间](screens/agent-night.jpg) |

## 日夜配色复核

![同一测试档案在两个版本中的吸奶汇总、节律预测和空相册](screens/compare.jpg)

在 390 像素标准字号下，读取 Chrome 的计算样式，将半透明背景与下层底色合成，再按相对亮度计算对比度。表中为指定元素与其实际背景的近似比值。采用 [W3C 文字对比度](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) 与 [非文字对比度](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) 的方法抽查，不代表整款应用通过无障碍认证。

| 抽查位置 | v1.5.19 | v1.5.20 |
| --- | ---: | ---: |
| 夜间吸奶量 | 1.27∶1 | 7.17∶1 |
| 夜间下次喂养时间 | 1.05∶1 | 12.41∶1 |
| 夜间关爱视角的空相册提示 | 1.15∶1 | 7.59∶1 |
| 白天七日趋势的普通柱 | 2.33∶1 | 3.77∶1 |

另查夜间普通趋势柱为 4.94∶1。日历选中日的样本活动点最低对比度，白天为 3.85∶1，夜间为 3.33∶1。更换分类色时要同时复查日期选中和未选中两种背景。

## 检查方法与范围

1. 用微信独立 WCC、WCSC 编译原生模板和样式。通过 [测试运行时](../../tests/runtime.mjs) 注入虚构的家庭、时钟、记录和微信 API，执行页面代码。在项目外的临时预览工具中展开组件、换算 rpx、映射浏览器表单与媒体节点。交付包不依赖预览工具。
2. 日夜配色验收时用无头 Chrome 批量测量 39 个状态，分别使用 320 和 390 像素宽度、标准和大字两档。156 组均满足文档宽度等于视口宽度，正文非空，图片加载成功。可横滑的分类栏另行检查。页面宽度测量无法排除所有局部截字。
3. 上一版交互复测在浏览器将点击连接到实际处理函数。测试档案初始 6 条记录、2 次排尿。打开「更多…」，切到「语音与文字」，返回「按类型记」，点「记小便」并确认，核对 7 条记录、3 次排尿。切到大字后点上次喂养，核对瓶喂趋势，再切到亲喂，只有 1 天有样本时均值为 15 分钟。未发送真实家庭或模型请求。
4. 迭代时修正了大字时间戳裁切、两套录入项目同时占屏、纯文字动态标成新照片、手记无内容时指引不足，以及夜间图表和切换控件对比度偏低等问题。
5. 浏览器替代层无法复现微信真机的胶囊、键盘、麦克风授权、后台计时恢复、原生 Canvas 合成和真实流式网络。上线前在 iOS、Android 和至少一部小屏手机核验这些项目。

## 每次修改都应复查

- 将时间设在午夜之后，准备昨天的亲喂、刚结束的吸奶和一笔未来时间。核对实际喂养的日期和间隔。点历史日期确认没有使用今天的间隔。
- 从日历补记，再从中间加号记今天。录音时切换面板应先提示结束。不要在切换标签或关闭抽屉时保存。
- 用长昵称、多档案、长成员称呼和大字模式检查按钮、记录时间、计量单位和安全区。拍照与语音取消后应回到原场景。
- 使用夜间模式切换页面、打开偏好、返回计时器、查看生长曲线和隐私弹层。确认重新打开手记后保留本机选择，家人的设置不变化。
- 切换芽芽档案，核对会话、草稿与提案归属。测试仅本人可见内容和关爱视角。模型不可用时应能继续手动记录。
- 运行 `node --test tests/design.test.mjs tests/palette.test.mjs` 检查核心交互与配色，随后按 [项目规则](../../AGENTS.md) 运行完整测试和编译。重拍受影响页面时只用虚构数据。
