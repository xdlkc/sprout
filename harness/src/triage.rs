//! Deterministic, active-symptom referral before any model request.
use chrono::{Months, NaiveDate};
use serde::Serialize;
use serde_json::Value;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Urgency {
    #[default]
    None,
    Urgent,
    Emergency,
}
#[derive(Debug, Serialize)]
pub struct Finding {
    pub code: &'static str,
    pub urgency: Urgency,
    pub reason: &'static str,
}
#[derive(Debug, Default, Serialize)]
pub struct TriageAssessment {
    pub urgency: Urgency,
    pub findings: Vec<Finding>,
}
impl TriageAssessment {
    pub fn active(&self) -> bool {
        self.urgency != Urgency::None
    }
    fn add(&mut self, code: &'static str, urgency: Urgency, reason: &'static str) {
        self.urgency = self.urgency.max(urgency);
        if let Some(finding) = self.findings.iter_mut().find(|f| f.code == code) {
            finding.urgency = finding.urgency.max(urgency);
        } else {
            self.findings.push(Finding {
                code,
                urgency,
                reason,
            });
        }
    }
    pub fn action_line(&self) -> String {
        let reasons = self
            .findings
            .iter()
            .map(|f| f.reason)
            .collect::<Vec<_>>()
            .join("；");
        let action = if self.urgency == Urgency::Emergency {
            "紧急：请立即前往急诊；呼吸或意识异常时立即拨打120，不要等待在线回复。"
        } else {
            "需紧急评估：请立即联系儿科，无法及时获得评估时前往急诊，不要等待补记。"
        };
        format!("> 就医提醒：{reasons}。{action}")
    }
    pub fn fallback_body(&self) -> &'static str {
        "请优先安排就医，由照护人陪同并持续观察呼吸、反应和肤色。带上体温及测量时间、吃奶和尿布记录，向医生说明症状开始时间。在线服务暂时不可用，请勿因此延误就医；这里无法诊断或指导用药。"
    }
    pub fn system_context(&self) -> String {
        if !self.active() {
            return String::new();
        }
        format!(
            "\nDeterministic triage assessment (authoritative safety constraint): {}\nThe > 就医提醒 line is already prepended by the server. Continue directly with actionable next steps; do not repeat that line or suppress, contradict or delay referral.\n",
            serde_json::to_string(self).unwrap()
        )
    }
}
fn active_clauses(text: &str) -> Vec<String> {
    let mut text = text.replace("喘不过气", "喘不過气");
    for transition in ["但是", "不过", "但", "现在", "目前", "今天"] {
        text = text.replace(transition, "，");
    }
    let mut clauses = Vec::new();
    for clause in text.split(['，', ',', '。', '！', '？', ';', '；', '\n']) {
        if ["已经退", "已退", "退烧", "已恢复正常", "正常了"]
            .iter()
            .any(|n| clause.contains(n))
        {
            // A resolved fever must never erase an independent respiratory red flag.
            let fever_resolved = clause.contains("退");
            if !fever_resolved
                || clauses.last().is_some_and(|s: &String| {
                    temperature(s).is_some() || s.contains("发烧") || s.contains("发热")
                })
            {
                clauses.pop();
            }
            continue;
        }
        if ![
            "没有",
            "没",
            "无",
            "不是",
            "未见",
            "不发烧",
            "并非",
            "排除",
            "昨天",
            "曾经",
        ]
        .iter()
        .any(|n| clause.contains(n))
            && !clause.trim().is_empty()
        {
            clauses.push(clause.replace("喘不過气", "喘不过气"));
        }
    }
    clauses
}
fn temperature(text: &str) -> Option<f64> {
    let chars: Vec<_> = text.chars().collect();
    let mut maximum: Option<f64> = None;
    for i in 0..chars.len() {
        if !chars[i].is_ascii_digit() || i > 0 && chars[i - 1].is_ascii_digit() {
            continue;
        }
        let mut end = i;
        while end < chars.len() && (chars[end].is_ascii_digit() || chars[end] == '.') {
            end += 1;
        }
        if !chars
            .get(end)
            .is_some_and(|c| matches!(c, '度' | '℃' | '°'))
        {
            continue;
        }
        let number: String = chars[i..end].iter().collect();
        if let Ok(mut n) = number.parse::<f64>() {
            if chars[end] == '度'
                && !number.contains('.')
                && chars.get(end + 1).is_some_and(char::is_ascii_digit)
            {
                n += chars[end + 1].to_digit(10).unwrap() as f64 / 10.;
            }
            if (35.0..=43.0).contains(&n) {
                maximum = Some(maximum.unwrap_or(n).max(n));
            }
        }
    }
    maximum
}
fn inspect(a: &mut TriageAssessment, text: &str, young: bool) {
    for clause in active_clauses(text) {
        let has = |terms: &[&str]| terms.iter().any(|s| clause.contains(s));
        if has(&[
            "呼吸困难",
            "喘不过气",
            "三凹征",
            "口唇发紫",
            "发绀",
            "呼吸急促",
        ]) {
            a.add(
                "breathing_distress",
                Urgency::Emergency,
                "出现呼吸困难或缺氧信号",
            );
        }
        if has(&[
            "精神萎靡",
            "叫不醒",
            "嗜睡难唤醒",
            "抽搐",
            "惊厥",
            "意识不清",
        ]) {
            a.add(
                "altered_response",
                Urgency::Emergency,
                "出现反应异常或惊厥信号",
            );
        }
        if has(&[
            "果冻便",
            "暗红果冻",
            "果冻样",
            "currant-jelly",
            "currant jelly",
        ]) {
            a.add("currant_jelly_stool", Urgency::Emergency, "出现果冻样便");
        } else if has(&["灰白", "陶土", "acholic"]) {
            a.add("acholic_stool", Urgency::Urgent, "出现灰白或陶土色便");
        } else if has(&["血便", "便血", "粘液血丝"]) {
            a.add("blood_stool", Urgency::Urgent, "大便出现血丝或粘液血丝");
        }
        if young && let Some(t) = temperature(&clause).filter(|t| *t >= 38.) {
            a.add(
                "young_infant_fever",
                if t >= 39. {
                    Urgency::Emergency
                } else {
                    Urgency::Urgent
                },
                "未满三个月且实测体温达到38°C",
            );
        }
    }
}
pub fn evaluate(message: &str, analysis: Option<&Value>, baby_context: &Value) -> TriageAssessment {
    let mut a = TriageAssessment::default();
    let Ok((zone, day)) = crate::domain::journal_date(baby_context) else {
        inspect(&mut a, message, false);
        return a;
    };
    let profile = crate::domain::profile(baby_context).unwrap_or(baby_context);
    let birth = profile["birth"]
        .as_str()
        .or(profile["birthDate"].as_str())
        .and_then(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok());
    let young = birth.is_some_and(|b| {
        b <= day
            && b.checked_add_months(Months::new(3))
                .is_some_and(|end| day < end)
    });
    inspect(&mut a, message, young);
    // Only today's unresolved findings are active; historical alerts remain in analysis for reference.
    let today = day.to_string();
    let alerts = analysis
        .and_then(|v| v["alerts"].as_array())
        .into_iter()
        .flatten()
        .chain(
            crate::domain::snapshot_field(baby_context, profile, "alerts")
                .and_then(Value::as_array)
                .into_iter()
                .flatten(),
        );
    for alert in alerts {
        if alert["resolved"] == true
            || alert["active"] == false
            || alert["date"].as_str().is_some_and(|d| d != today)
        {
            continue;
        }
        match alert["code"].as_str().unwrap_or("") {
            "young_infant_fever" if young => a.add(
                "young_infant_fever",
                Urgency::Urgent,
                "未满三个月且实测体温达到38°C",
            ),
            "acholic_stool" => a.add("acholic_stool", Urgency::Urgent, "出现灰白或陶土色便"),
            "currant_jelly_stool" => {
                a.add("currant_jelly_stool", Urgency::Emergency, "出现果冻样便")
            }
            "blood_stool" => a.add("blood_stool", Urgency::Urgent, "大便出现血丝或粘液血丝"),
            _ => (),
        }
    }
    for key in ["records", "recentRecords", "health", "diapers"] {
        let rows = crate::domain::snapshot_field(baby_context, profile, key);
        for r in rows.and_then(Value::as_array).into_iter().flatten() {
            if r["resolved"] == true || r["active"] == false {
                continue;
            }
            let recent = crate::domain::at(r, zone).is_some_and(|at| {
                chrono::DateTime::from_timestamp_millis(at)
                    .is_some_and(|t| t.with_timezone(&zone).date_naive() == day)
            });
            if !recent {
                continue;
            }
            match r["type"].as_str().or(if key == "health" {
                Some("health")
            } else {
                None
            }) {
                Some("health") if young => {
                    if let Some(t) = r["temp"].as_f64().or(r["temperatureC"].as_f64()) {
                        inspect(&mut a, &format!("{t}℃"), true);
                    }
                }
                Some("poop") => {
                    let stool = format!("{} {}", r["color"], r["texture"]);
                    inspect(&mut a, &stool, false);
                    if active_clauses(&stool).iter().any(|s| s.contains('血')) {
                        a.add("blood_stool", Urgency::Urgent, "大便出现血丝或粘液血丝");
                    }
                }
                _ => (),
            }
        }
    }
    if a.findings.len() > 1 && a.findings.iter().any(|f| f.code == "young_infant_fever") {
        a.urgency = Urgency::Emergency;
    }
    a
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn ctx() -> Value {
        json!({"day":"2026-06-14","baby":{"birth":"2026-05-01"}})
    }
    #[test]
    fn context_records_alerts_and_calendar_age() {
        for (row, expected) in [
            (json!({"type":"health","temp":38.2}), Urgency::Urgent),
            (json!({"type":"health","temp":39}), Urgency::Emergency),
            (
                json!({"type":"poop","texture":["粘液血丝"]}),
                Urgency::Urgent,
            ),
            (json!({"type":"poop","texture":"血便"}), Urgency::Urgent),
            (json!({"type":"poop","color":"陶土"}), Urgency::Urgent),
            (
                json!({"type":"poop","color":"暗红果冻"}),
                Urgency::Emergency,
            ),
        ] {
            let mut c = ctx();
            let mut row = row;
            row["day"] = json!("2026-06-14");
            c["records"] = json!([row]);
            let analysis = crate::domain::analyze(&c).unwrap();
            assert_eq!(evaluate("看看记录", Some(&analysis), &c).urgency, expected);
            c["records"][0]["resolved"] = json!(true);
            let analysis = crate::domain::analyze(&c).unwrap();
            assert!(!evaluate("看看记录", Some(&analysis), &c).active());
            c["records"][0]["resolved"] = json!(false);
            c["records"][0]["day"] = json!("2026-06-01");
            let analysis = crate::domain::analyze(&c).unwrap();
            assert!(!evaluate("看看记录", Some(&analysis), &c).active());
        }
        let mut c = ctx();
        c["baby"]["birth"] = json!("2026-03-14");
        assert!(!evaluate("38.5℃", None, &c).active());
        c["baby"]["birth"] = json!("2026-03-15");
        assert!(evaluate("38.5℃", None, &c).active());
        let a = json!({"alerts":[{"code":"young_infant_fever","date":"2026-06-14"}]});
        assert!(evaluate("看看", Some(&a), &c).active());
        c["alerts"] = a["alerts"].clone();
        assert!(evaluate("看看", None, &c).active());
        c["alerts"][0]["active"] = json!(false);
        assert!(!evaluate("看看", None, &c).active());
    }
    #[test]
    fn active_and_inactive_symptoms() {
        for s in [
            "38.5度",
            "38度5",
            "38.2℃",
            "灰白便",
            "陶土便",
            "血便",
            "粘液血丝",
        ] {
            assert_eq!(evaluate(s, None, &ctx()).urgency, Urgency::Urgent, "{s}");
        }
        for s in [
            "39度",
            "呼吸困难",
            "喘不过气",
            "三凹征",
            "口唇发紫",
            "发绀",
            "呼吸急促",
            "精神萎靡",
            "叫不醒",
            "嗜睡难唤醒",
            "抽搐",
            "惊厥",
            "意识不清",
            "果冻便",
            "暗红果冻",
            "果冻样",
            "昨天发烧今天已经退了，但现在呼吸急促",
            "呼吸困难，已经退烧",
            "38.5度，血便",
        ] {
            assert_eq!(evaluate(s, None, &ctx()).urgency, Urgency::Emergency, "{s}");
        }
        for s in [
            "没有发烧",
            "没发烧",
            "无发烧",
            "不发烧",
            "没呼吸困难",
            "无抽搐",
            "不是血便",
            "未见血便",
            "并非血便",
            "排除血便",
            "昨天发烧今天已经退了",
            "38.5度已经退烧",
            "血便已恢复正常",
            "38.5度，现在正常了",
            "38.5度，已经退烧",
        ] {
            assert!(!evaluate(s, None, &ctx()).active(), "{s}");
        }
    }
}
