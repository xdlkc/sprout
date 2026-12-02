---
name: who-growth-and-redflags
description: 解读 WHO 0–12 月龄体重、身长、头围百分位区间和早产矫正月龄，识别需要及时就医的表现。
version: 1.0
triggers: [体重, 生长曲线, 早产, 发烧, 果冻便, percentile]
---
# 生长曲线与就医信号 · Growth and triage

使用 baby_context_analyze，确认性别、出生日期、出生孕周和测量当天的日期。体重 kg、卧位身长 cm、头围 cm 可以分别记录。只有体重时仅解释体重，保留另外两项为空。

出生孕周不足 37 周时，矫正天龄等于实际天龄减去 (40 − 出生孕周) × 7。在预计足月日前不套用足月曲线。按性别及测量时月龄对 WHO 月表 P3、P50、P97 做插值，给区间和连续测量趋势。复测时尽量使用相同设备和方法。百分位反映参考人群排序，单次数据不足以判断疾病。[WHO 体重](https://www.who.int/tools/child-growth-standards/standards/weight-for-age) · [AAP 矫正月龄](https://www.healthychildren.org/English/ages-stages/baby/preemie/Pages/Corrected-Age-For-Preemies.aspx)

## 先判断就医时效
- 按实际月龄识别未满三个月且实测体温 ≥38°C：立即联系儿科接受紧急评估；联系不上或精神状态差应立即急诊。询问测温方式，勿让补记数据延误就医。[AAP 发热](https://www.healthychildren.org/English/health-issues/conditions/fever/Pages/Fever-and-Your-Baby.aspx)
- 反复或明确灰白、陶土色便应尽快联系儿科，暗红果冻样便应立即急诊。照片仅辅助说明外观，不能确诊。[AAP 大便颜色](https://www.healthychildren.org/English/ages-stages/baby/Pages/The-Many-Colors-of-Poop.aspx)
- 血便或粘液血丝应尽快联系儿科评估；呼吸困难、口唇发紫、叫不醒或惊厥应立即急诊，呼吸或意识异常时拨打120。服务端已给出就医提醒时直接延续行动建议，不重复提醒行，不弱化转诊。
- 先给行动建议，再列出可带去的时间、体温、吃奶和尿布记录。历史记录注明日期，先确认症状现在是否仍在。
