# 浏览器截图与复测清单

[设计决策与规范](README.md) · [八屏总览](screens/overview.jpg)

## 已检查的页面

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
2. 本次用无头 Chrome 批量测量 39 个状态，分别使用 320 和 390 像素宽度、标准和大字两档。156 组均满足文档宽度等于视口宽度，正文非空，图片加载成功。可横滑的分类栏另行检查。页面宽度测量无法排除所有局部截字。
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
