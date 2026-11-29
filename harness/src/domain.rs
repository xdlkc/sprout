//! The packaged tables match the Mini-Program's who-data.js (WHO monthly field tables)
//! and the 100 reference servings in food-catalog.js (meals catalog 2445517).
//! Free-text aliases can flag exposure timing. Only catalog servings have nutrient estimates.
use crate::{Error, Result, store::field};
use chrono::{DateTime, Datelike, Days, FixedOffset, Local, Months, NaiveDate, TimeZone, Utc};
use serde_json::{Value, json};
use std::sync::LazyLock;
static WHO: LazyLock<Value> =
    LazyLock::new(|| serde_json::from_str(include_str!("../data/who.json")).unwrap());
#[derive(serde::Deserialize)]
struct Serving {
    nutrients: [f64; 4],
    allergens: Vec<String>,
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct Catalog {
    foods: std::collections::HashMap<String, Serving>,
    exposure_aliases: std::collections::HashSet<String>,
}
static CATALOG: LazyLock<Catalog> =
    LazyLock::new(|| serde_json::from_str(include_str!("../data/nutrients.json")).unwrap());
pub fn catalog_food_names() -> Vec<&'static str> {
    let mut names: Vec<_> = CATALOG.foods.keys().map(String::as_str).collect();
    names.sort_unstable();
    names
}
const HOUR: i64 = 3_600_000;
fn object<'a>(v: &'a Value, keys: &[&str]) -> &'a Value {
    keys.iter()
        .filter_map(|k| v.get(k))
        .find(|x| x.is_object())
        .unwrap_or(v)
}
fn num(v: &Value, keys: &[&str]) -> Option<f64> {
    keys.iter()
        .find_map(|k| v[*k].as_f64())
        .filter(|n| n.is_finite())
}
fn string<'a>(v: &'a Value, keys: &[&str]) -> Option<&'a str> {
    keys.iter().find_map(|k| v[*k].as_str())
}
fn date(s: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").ok()
}
fn millis(v: &Value) -> Option<i64> {
    v.as_i64()
        .or_else(|| {
            DateTime::parse_from_rfc3339(v.as_str()?)
                .ok()
                .map(|t| t.timestamp_millis())
        })
        .filter(|t| Utc.timestamp_millis_opt(*t).single().is_some())
}
pub(crate) fn at(v: &Value, zone: FixedOffset) -> Option<i64> {
    millis(&v["at"])
        .or_else(|| millis(&v["timestamp"]))
        .or_else(|| {
            let d = date(string(v, &["day", "date"])?)?;
            let t = v["time"].as_str().unwrap_or("12:00");
            Some(
                zone.from_local_datetime(
                    &d.and_time(chrono::NaiveTime::parse_from_str(t, "%H:%M").ok()?),
                )
                .single()?
                .timestamp_millis(),
            )
        })
}
fn local_day(ms: i64, z: FixedOffset) -> Option<NaiveDate> {
    Some(z.timestamp_millis_opt(ms).single()?.date_naive())
}
pub fn profile(ctx: &Value) -> Result<&Value> {
    if let Some(babies) = ctx.get("babies") {
        let id = field(ctx, "active")?;
        let mut selected = babies
            .as_array()
            .ok_or_else(|| Error::bad("Invalid babies list"))?
            .iter()
            .filter(|b| b["id"] == id);
        let baby = selected
            .next()
            .ok_or_else(|| Error::bad("Active baby not found"))?;
        if selected.next().is_some() {
            return Err(Error::bad("Ambiguous active baby"));
        }
        return Ok(baby);
    }
    Ok(object(
        ctx,
        &["activeBaby", "baby", "profile", "babyProfile"],
    ))
}
pub fn snapshot_field<'a>(ctx: &'a Value, p: &'a Value, key: &str) -> Option<&'a Value> {
    if ctx.get("babies").is_some() {
        p.get(key)
    } else {
        ctx.get(key).or_else(|| p.get(key))
    }
}
pub fn profile_digest(p: &Value) -> Value {
    let mut v = json!({});
    for k in [
        "id",
        "name",
        "birth",
        "birthDate",
        "sex",
        "gest",
        "gestationalWeeks",
        "delivery",
        "stage",
    ] {
        if let Some(s) = p.get(k)
            && (s.is_string() || s.is_number())
        {
            v[k] = s.clone();
        }
    }
    v
}
fn rows<'a>(ctx: &'a Value, p: &'a Value) -> Vec<(&'a str, &'a Value)> {
    let lookup = |key: &str| snapshot_field(ctx, p, key).and_then(Value::as_array);
    if let Some(rs) = lookup("records").or_else(|| lookup("recentRecords")) {
        return rs
            .iter()
            .filter_map(|r| Some((r["type"].as_str()?, r)))
            .collect();
    }
    let mut out = vec![];
    for (key, kind) in [
        ("feeding", "bottle"),
        ("sleep", "sleep"),
        ("growth", "growth"),
        ("diapers", "pee"),
        ("health", "health"),
        ("vaccines", "health"),
    ] {
        if let Some(rs) = lookup(key) {
            out.extend(rs.iter().map(|r| (r["type"].as_str().unwrap_or(kind), r)));
        }
    }
    out
}
fn age_months(birth: NaiveDate, day: NaiveDate) -> Option<f64> {
    if day < birth {
        return None;
    }
    let mut months =
        ((day.year() - birth.year()) * 12 + day.month() as i32 - birth.month() as i32) as u32;
    if birth.checked_add_months(Months::new(months))? > day {
        months -= 1;
    }
    let from = birth.checked_add_months(Months::new(months))?;
    let to = birth.checked_add_months(Months::new(months + 1))?;
    Some(months as f64 + (day - from).num_days() as f64 / (to - from).num_days() as f64)
}
fn growth(p: &Value, r: &Value, day: NaiveDate) -> Option<Value> {
    let birth = date(string(p, &["birth", "birthDate"])?)?;
    let gest = num(p, &["gest", "gestationalWeeks", "gestationalAgeWeeks"]);
    let correction = gest
        .filter(|g| (20.0..37.0).contains(g))
        .map(|g| ((40.0 - g) * 7.0).round() as u64)
        .unwrap_or(0);
    let base = birth.checked_add_days(Days::new(correction))?;
    let age = age_months(base, day);
    let sex = match string(p, &["sex", "gender"]) {
        Some("girls" | "girl" | "female" | "女") => Some("girls"),
        Some("boys" | "boy" | "male" | "男") => Some("boys"),
        _ => None,
    };
    let mut values = json!({});
    for (key, alias) in [
        ("weight", "weightKg"),
        ("length", "lengthCm"),
        ("head", "headCm"),
    ] {
        let Some(n) = num(r, &[key, alias]).filter(|v| *v > 0.0) else {
            continue;
        };
        let mut v = json!({"value":n,"unit":if key=="weight"{"kg"}else{"cm"},"band":null});
        if let (Some(sex), Some(m)) = (sex, age.filter(|a| (0.0..=12.0).contains(a))) {
            let table = &WHO[key][sex];
            let lo = m.floor() as usize;
            let hi = m.ceil() as usize;
            let [p3, p50, p97] = [0, 1, 2].map(|i| {
                let a = table[lo][i].as_f64().unwrap();
                let b = table[hi][i].as_f64().unwrap();
                a + (b - a) * m.fract()
            });
            v["p3"] = json!(p3);
            v["p50"] = json!(p50);
            v["p97"] = json!(p97);
            v["band"] = json!(if n < p3 {
                "<P3"
            } else if n < p50 {
                "P3–P50"
            } else if n <= p97 {
                "P50–P97"
            } else {
                ">P97"
            });
        }
        values[key] = v;
    }
    Some(
        json!({"date":day,"chronologicalDays":(day-birth).num_days(),"correctedDays":(day-base).num_days(),"correctedMonths":age,"measurements":values}),
    )
}
fn meal_rows<'a>(ctx: &'a Value, p: &'a Value, zone: FixedOffset) -> Vec<(i64, &'a Value)> {
    let mut out = vec![];
    if let Some(days) = snapshot_field(ctx, p, "days").and_then(Value::as_object) {
        for (day, journal) in days {
            if let Some(ms) = journal["meals"].as_array() {
                for (i, m) in ms.iter().enumerate() {
                    let t = m["time"].as_str().unwrap_or(
                        ["07:30", "10:00", "12:00", "15:00", "18:00", "20:30"][i.min(5)],
                    );
                    if let Some(ts) = at(&json!({"day":day,"time":t}), zone) {
                        out.push((ts, m));
                    }
                }
            }
        }
    } else if let Some(ms) = snapshot_field(ctx, p, "meals").and_then(Value::as_array) {
        for m in ms {
            if let Some(ts) = at(m, zone) {
                out.push((ts, m));
            }
        }
    }
    out
}
fn names(v: &Value) -> Vec<&str> {
    v.as_array()
        .into_iter()
        .flatten()
        .filter_map(|f| f.as_str().or_else(|| f["name"].as_str()))
        .collect()
}
fn symptom(kind: &str, r: &Value) -> Option<&'static str> {
    if kind == "health" && r["eczema"] == true {
        return Some("湿疹");
    }
    if kind == "health" && r["rash"] == true {
        return Some("皮疹");
    }
    if kind == "poop"
        && names(&r["texture"])
            .iter()
            .any(|s| s.contains("血") || s.contains("blood"))
    {
        return Some("血丝便");
    }
    None
}
fn overlap(start: i64, end: i64, lo: i64, hi: i64) -> i64 {
    end.min(hi).saturating_sub(start.max(lo)).max(0)
}
pub(crate) fn journal_date(ctx: &Value) -> Result<(FixedOffset, NaiveDate)> {
    let offset = ctx["utcOffsetMinutes"]
        .as_i64()
        .unwrap_or(i64::from(Local::now().offset().local_minus_utc()) / 60);
    if !(-840..=840).contains(&offset) {
        return Err(Error::bad("Invalid UTC offset"));
    }
    let zone = FixedOffset::east_opt(offset as i32 * 60).unwrap();
    let day = match string(ctx, &["day", "date", "asOf"]) {
        Some(s) => date(s)
            .or_else(|| {
                DateTime::parse_from_rfc3339(s)
                    .ok()
                    .map(|t| t.with_timezone(&zone).date_naive())
            })
            .ok_or_else(|| Error::bad("Invalid snapshot date"))?,
        None => Utc::now().with_timezone(&zone).date_naive(),
    };
    Ok((zone, day))
}
pub fn analyze(ctx: &Value) -> Result<Value> {
    if !ctx.is_object() {
        return Err(Error::bad("babyContext must be a JSON object"));
    }
    let p = profile(ctx)?;
    let (zone, day) = journal_date(ctx)?;
    let offset = zone.local_minus_utc() / 60;
    let lo = zone
        .from_local_datetime(&day.and_hms_opt(0, 0, 0).unwrap())
        .single()
        .unwrap()
        .timestamp_millis();
    let hi = lo + 24 * HOUR;
    let birth = string(p, &["birth", "birthDate"]).and_then(date);
    let mut bottle = 0.;
    let mut feeds = 0;
    let mut breast = 0.;
    let mut pumped_ml = 0.;
    let mut pumped_count = 0;
    let mut sleep = 0;
    let mut pee = 0;
    let mut poop = 0;
    let mut growths = Vec::new();
    let mut moments = Vec::new();
    let mut alerts = Vec::new();
    let mut symptoms = Vec::new();
    for (kind, r) in rows(ctx, p) {
        let Some(ts) = at(r, zone) else { continue };
        let Some(d) = local_day(ts, zone) else {
            continue;
        };
        if kind == "sleep" {
            if let Some(ss) = r["segments"].as_array() {
                for s in ss {
                    if let (Some(a), Some(b)) = (millis(&s[0]), millis(&s[1])) {
                        sleep += overlap(a, b, lo, hi);
                    }
                }
            } else if let Some(end) = millis(&r["end"])
                .or_else(|| ts.checked_add(r["duration"].as_i64()?))
                .or_else(|| ts.checked_add((num(r, &["minutes"])? * 60000.) as i64))
            {
                sleep += overlap(ts, end, lo, hi);
            }
        }
        if d == day {
            match kind {
                "bottle" => {
                    bottle += num(r, &["ml", "volumeMl"]).unwrap_or(0.).max(0.);
                    feeds += 1;
                }
                "breast" if r["way"] == "吸奶器" => {
                    pumped_ml += num(r, &["pumpedMl"]).unwrap_or(0.).max(0.);
                    pumped_count += 1;
                }
                "breast" => {
                    breast += num(r, &["minutes"])
                        .or_else(|| Some(num(r, &["duration"])? / 60000.))
                        .unwrap_or(0.)
                        .max(0.);
                    feeds += 1;
                }
                "pee" => pee += 1,
                "poop" => poop += 1,
                _ => {}
            }
        }
        if let Some(label) = symptom(kind, r) {
            symptoms.push((ts, label));
        }
        if d > day {
            continue;
        }
        if kind == "moment" && (day - d).num_days() < 7 {
            moments.push((
                ts,
                json!({"at":ts, "text":r["text"].as_str().unwrap_or(""), "tags":names(&r["tags"])}),
            ));
        }
        if kind == "growth"
            && let Some(g) = growth(p, r, d)
        {
            growths.push(g);
        }
        let color = string(r, &["color", "stoolColor"])
            .unwrap_or("")
            .to_lowercase();
        let alert = if kind == "health"
            && num(r, &["temp", "temperatureC"]).is_some_and(|n| n >= 38.)
            && birth.is_some_and(|b| {
                d >= b
                    && b.checked_add_months(Months::new(3))
                        .is_some_and(|end| d < end)
            }) {
            Some((
                "young_infant_fever",
                "urgent",
                "未满三个月且体温达到 38°C，请立即联系儿科接受紧急评估。",
            ))
        } else if kind == "poop"
            && ["灰白", "陶土", "acholic", "clay", "chalk", "white stool"]
                .iter()
                .any(|s| color.contains(s))
        {
            Some((
                "acholic_stool",
                "urgent",
                "灰白或陶土色便，请尽快联系儿科。",
            ))
        } else if kind == "poop"
            && ["果冻", "currant jelly", "currant-jelly"]
                .iter()
                .any(|s| color.contains(s))
        {
            Some((
                "currant_jelly_stool",
                "emergency",
                "暗红果冻样大便，请立即急诊就医。",
            ))
        } else {
            None
        };
        if let Some((code, urgency, message)) = alert {
            alerts.push(json!({"code":code,"urgency":urgency,"message":message,"date":d,"at":ts}));
        }
    }
    let mut macros = [0.; 4];
    let mut unknown = Vec::new();
    let mut correlations = Vec::new();
    for (ts, m) in meal_rows(ctx, p, zone) {
        let foods = m["foods"].as_array().map(Vec::as_slice).unwrap_or_default();
        if (lo..hi).contains(&ts) {
            for f in foods {
                let name = f.as_str().or_else(|| f["name"].as_str()).unwrap_or("");
                let portions = f["servings"].as_f64().unwrap_or(1.).max(0.);
                if let Some(serving) = CATALOG.foods.get(name) {
                    for (i, n) in serving.nutrients.iter().enumerate() {
                        macros[i] += n * portions;
                    }
                } else if !name.is_empty() {
                    unknown.push(name);
                }
            }
        }
        let exposures: Vec<_> = names(&m["foods"])
            .into_iter()
            .filter(|name| {
                if let Some(serving) = CATALOG.foods.get(*name) {
                    return !serving.allergens.is_empty();
                }
                CATALOG.exposure_aliases.contains(*name)
                    || [
                        "牛奶", "虾", "海鲜", "鲈鱼", "贝类", "螃蟹", "milk", "shrimp", "egg",
                        "peanut", "soy", "fish",
                    ]
                    .iter()
                    .any(|word| name.to_lowercase().contains(word))
            })
            .collect();
        if exposures.is_empty() {
            continue;
        }
        for &(sym_at, label) in &symptoms {
            if ((lo..hi).contains(&sym_at) || (lo..hi).contains(&ts))
                && (0..=48 * HOUR).contains(&(sym_at - ts))
                && !foods.is_empty()
                && correlations.len() < 256
            {
                correlations.push(json!({"foods":exposures,"mealAt":ts,"symptomAt":sym_at,"symptom":label,"hoursApart":(sym_at-ts) as f64/HOUR as f64}));
            }
        }
    }
    growths.sort_by(|a, b| a["date"].as_str().cmp(&b["date"].as_str()));
    moments.sort_by_key(|(ts, _)| std::cmp::Reverse(*ts));
    let recent_moments: Vec<_> = moments.into_iter().take(8).map(|(_, row)| row).collect();
    let [protein, iron, calcium, fiber] = macros.map(|v| (v * 100.).round() / 100.);
    Ok(
        json!({"day":day,"utcOffsetMinutes":offset,"profile":profile_digest(p),"daily":{"bottleMl":bottle,"feedingCount":feeds,"breastMinutes":breast,"pumpedMl":pumped_ml,"pumpedCount":pumped_count,"sleepMinutes":sleep as f64/60000.,"pee":pee,"poop":poop},
        "growth":growths,"recentMoments":recent_moments,"alerts":alerts,"maternalIntake":{"protein":protein,"iron":iron,"calcium":calcium,"fiber":fiber,"units":{"protein":"g","iron":"mg","calcium":"mg","fiber":"g"},"unknownFoods":unknown},"correlations":correlations,"correlationWindowHours":48}),
    )
}
pub const KINDS: [&str; 11] = [
    "meal",
    "moment",
    "growth",
    "bottle",
    "breast",
    "poop",
    "pee",
    "sleep",
    "care",
    "health",
    "inventory",
];
pub fn action(args: &Value) -> Result<Value> {
    let kind = field(args, "type")?;
    let e = &args["fields"];
    if !e.is_object() || e.to_string().len() > 8192 {
        return Err(Error::bad("Expected bounded journal fields"));
    }
    let allowed: &[&str] = match kind {
        "meal" => &["foods", "slot", "status", "water"],
        "moment" => &["text", "tags"],
        "growth" => &["weight", "length", "head"],
        "bottle" => &["ml", "milk", "flags", "itemId"],
        "breast" => &["way", "side", "drained", "minutes", "pumpedMl"],
        "poop" => &["color", "texture", "amount", "private"],
        "pee" => &["urine", "weight", "red"],
        "sleep" => &["minutes", "end", "method"],
        "care" => &["care", "bathTemp"],
        "health" => &[
            "sub", "temp", "med", "vaccine", "dose", "rash", "eczema", "site", "reaction",
        ],
        "inventory" => &[
            "cat",
            "brand",
            "name",
            "size",
            "unit",
            "qty",
            "remaining",
            "diaperSize",
            "maxWeight",
            "ratio",
            "scoop",
            "temp",
            "price",
        ],
        _ => return Err(Error::bad("Unknown journal type")),
    };
    for (key, value) in e.as_object().unwrap() {
        let name = key.as_str();
        if !allowed.contains(&name) && !matches!(name, "day" | "time" | "at" | "note") {
            return Err(Error::bad("Unexpected field for this journal type"));
        }
        let ok = match name {
            "day" => value.as_str().and_then(date).is_some(),
            "time" => value
                .as_str()
                .is_some_and(|s| chrono::NaiveTime::parse_from_str(s, "%H:%M").is_ok()),
            "at" | "end" => millis(value).is_some(),
            "foods" | "flags" | "texture" | "care" | "reaction" | "status" | "tags" => {
                value.as_array().is_some_and(|a| {
                    a.iter()
                        .all(|s| s.as_str().is_some_and(|s| !s.trim().is_empty()))
                })
            }
            "eczema" | "rash" | "red" | "private" => value.is_boolean(),
            "slot" => {
                matches!(
                    value.as_str(),
                    Some("早餐" | "早点" | "午餐" | "午点" | "晚餐" | "夜宵")
                ) || value.as_u64().is_some_and(|n| n < 6)
            }
            "ml" | "pumpedMl" | "minutes" | "weight" | "length" | "head" | "temp" | "bathTemp"
            | "qty" | "size" | "remaining" | "water" | "maxWeight" | "ratio" | "scoop"
            | "price"
                if !(kind == "pee" && name == "weight") =>
            {
                value.is_number()
            }
            _ => value.is_string(),
        };
        if !ok {
            return Err(Error::bad("Unexpected journal field type"));
        }
    }
    let nonempty = |k: &str| e[k].as_str().is_some_and(|s| !s.trim().is_empty());
    let strings = |k: &str| {
        e[k].as_array().is_some_and(|v| {
            !v.is_empty()
                && v.iter()
                    .all(|s| s.as_str().is_some_and(|s| !s.trim().is_empty()))
        })
    };
    let range =
        |k: &str, min: f64, max: f64| e[k].as_f64().is_some_and(|n| (min..=max).contains(&n));
    let valid = match kind {
        "moment" => {
            e["text"]
                .as_str()
                .is_some_and(|s| (1..=1000).contains(&s.trim().chars().count()))
                && e["tags"].as_array().is_none_or(|tags| tags.len() <= 8)
        }
        "meal" => {
            strings("foods")
                && e.get("water")
                    .is_none_or(|w| w.as_f64().is_some_and(|ml| ml >= 0.))
        }
        "bottle" => range("ml", 10., 240.),
        "growth" => {
            let limits = [
                ("weight", 1., 18.),
                ("length", 30., 95.),
                ("head", 22., 55.),
            ];
            limits.iter().any(|(k, _, _)| e.get(*k).is_some())
                && limits
                    .iter()
                    .all(|(k, lo, hi)| e.get(*k).is_none() || range(k, *lo, *hi))
        }
        "breast" if e["way"] == "吸奶器" => {
            matches!(e["side"].as_str(), Some("双侧" | "左侧" | "右侧"))
                && range("pumpedMl", 5., 500.)
                && e.get("minutes").is_none_or(|_| range("minutes", 0., 60.))
                && e.get("drained").is_none()
        }
        "breast" => {
            e.get("way").is_none_or(|w| w == "亲喂")
                && e.get("pumpedMl").is_none()
                && range("minutes", 1., 45.)
                && matches!(e["side"].as_str(), Some("左侧" | "右侧" | "left" | "right"))
        }
        "poop" => nonempty("color"),
        "pee" => nonempty("urine") || nonempty("weight"),
        "sleep" => match (millis(&e["at"]), millis(&e["end"])) {
            (Some(a), Some(b)) => b > a && b - a <= 24 * HOUR,
            _ => range("minutes", 0.01, 1440.),
        },
        "care" => {
            strings("care")
                && e.get("bathTemp")
                    .is_none_or(|_| range("bathTemp", 36., 40.))
        }
        "health" => match e["sub"].as_str() {
            Some("量体温") => range("temp", 36., 40.5),
            Some("打针疫苗") => nonempty("vaccine"),
            Some("喂补剂/药") => nonempty("med"),
            _ => false,
        },
        "inventory" => {
            nonempty("brand")
                && nonempty("name")
                && range("size", 0.1, 1_000_000.)
                && matches!(
                    e["cat"].as_str(),
                    Some("奶粉" | "纸尿裤" | "洗护医药" | "喂养器具")
                )
                && nonempty("unit")
                && [
                    ("maxWeight", 1., 50.),
                    ("scoop", 0.1, 100.),
                    ("ratio", 0.1, 1000.),
                    ("temp", 1., 100.),
                    ("price", 0., 1_000_000.),
                ]
                .iter()
                .all(|(k, lo, hi)| e.get(*k).is_none() || range(k, *lo, *hi))
                && (e["cat"] != "奶粉" || e["unit"] == "g")
                && (e["cat"] != "纸尿裤" || e["unit"] == "片")
                && e.get("qty")
                    .is_none_or(|n| n.as_u64().is_some_and(|n| (1..=9999).contains(&n)))
                && e.get("remaining").is_none_or(|_| {
                    range(
                        "remaining",
                        0.,
                        e["size"].as_f64().unwrap_or(0.) * e["qty"].as_f64().unwrap_or(1.),
                    )
                })
        }
        _ => false,
    };
    if !valid {
        return Err(Error::bad(
            "Invalid journal type or missing/out-of-range fields for this entry",
        ));
    }
    let mut fields = e.clone();
    if kind == "moment" {
        fields["text"] = json!(e["text"].as_str().unwrap().trim());
        if let Some(tags) = e["tags"].as_array() {
            let mut unique = Vec::new();
            for tag in tags {
                let tag = tag.as_str().unwrap().trim();
                if !unique.contains(&tag) {
                    unique.push(tag);
                }
            }
            fields["tags"] = json!(unique);
        }
    }
    if kind == "growth" {
        fields["growthKeys"] = json!(
            ["weight", "length", "head"]
                .into_iter()
                .filter(|k| e.get(*k).is_some())
                .collect::<Vec<_>>()
        );
    }
    if kind == "breast" {
        fields["side"] = json!(match e["side"].as_str() {
            Some("left") => "左侧",
            Some("right") => "右侧",
            Some(s) => s,
            None => unreachable!(),
        });
    }
    if kind == "inventory" && fields.get("remaining").is_none() {
        fields["remaining"] = json!(e["size"].as_f64().unwrap() * e["qty"].as_f64().unwrap_or(1.));
    }
    Ok(
        json!({"type":kind,"fields":fields,"title":args["title"].as_str().unwrap_or(kind),"requiresConfirmation":true}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn baby() -> Value {
        json!({"id":"chosen","name":"芽","sex":"girls","birth":"2026-01-01","gest":36,
            "records":[
              {"type":"growth","day":"2026-01-02","weight":2.3},
              {"type":"growth","day":"2026-01-29","weight":3.2},
              {"type":"growth","day":"2026-02-28","length":53,"head":35},
              {"type":"bottle","day":"2026-02-26","ml":70},
              {"type":"breast","day":"2026-02-26","duration":600000},
              {"type":"breast","way":"吸奶器","day":"2026-02-26","pumpedMl":130,"duration":900000},
              {"type":"breast","way":"吸奶器","day":"2026-02-26","pumpedMl":50},
              {"type":"sleep","at":"2026-02-25T23:50:00Z","end":"2026-02-26T00:40:00Z"},
              {"type":"poop","day":"2026-02-26","color":"灰白陶土色"},
              {"type":"poop","day":"2026-02-26","color":"暗红果冻色"},
              {"type":"pee","day":"2026-02-26"},
              {"type":"health","day":"2026-02-26","temp":38.0,"eczema":true},
              {"type":"health","day":"2026-02-27","temp":36.9,"rash":true},
              {"type":"health","day":"2026-04-01","temp":38.1}],
            "days":{"2026-02-24":{"meals":[{"time":"12:00","foods":["清蒸鲈鱼"]}]},
                    "2026-02-26":{"meals":[{"time":"12:00","foods":["纯牛奶","杂粮饭","未知配菜"]}]}}})
    }
    #[test]
    fn actual_family_export_selects_only_the_active_baby_and_preserves_partial_growth() {
        let export = json!({"active":"chosen","babies":[{"id":"other","name":"sibling","records":[{"type":"bottle","day":"2026-02-26","ml":200}]},baby()],
            "day":"2026-02-26","utcOffsetMinutes":0});
        let v = analyze(&export).unwrap();
        assert_eq!(v["profile"]["id"], "chosen");
        assert_eq!(
            v["daily"],
            json!({"bottleMl":70.0,"feedingCount":2,"breastMinutes":10.0,"pumpedMl":180.0,"pumpedCount":2,"sleepMinutes":40.0,"pee":1,"poop":2})
        );
        assert_eq!(v["alerts"].as_array().unwrap().len(), 3);
        assert_eq!(
            v["growth"][0]["measurements"]["weight"]["band"],
            Value::Null
        );
        let g = &v["growth"][1];
        assert_eq!(g["correctedDays"], 0);
        assert_eq!(g["measurements"]["weight"]["p50"], 3.2);
        assert!(g["measurements"].get("head").is_none());
        assert_eq!(v["maternalIntake"]["protein"], 10.6);
        assert_eq!(v["maternalIntake"]["iron"], 1.2);
        assert_eq!(v["maternalIntake"]["calcium"], 235.0);
        assert_eq!(v["maternalIntake"]["fiber"], 2.8);
        assert_eq!(v["maternalIntake"]["unknownFoods"], json!(["未知配菜"]));
        let links = v["correlations"].as_array().unwrap();
        assert!(links.iter().any(|x| x["hoursApart"] == 48.0));
        assert!(
            links
                .iter()
                .any(|x| x["hoursApart"] == 24.0 && x["symptom"] == "皮疹")
        );
        assert!(analyze(&json!({"active":"missing","babies":[baby()]})).is_err());
    }
    #[test]
    fn expanded_meal_catalog_matches_reference_servings_and_free_text_allergen_hints() {
        let ctx = json!({"day":"2026-02-26","utcOffsetMinutes":0,"meals":[
            {"day":"2026-02-26","time":"06:00","foods":["菠菜","香蕉","原味酸奶"]}],
            "records":[{"day":"2026-02-26","time":"15:00","type":"health","eczema":true}]});
        let analysis = analyze(&ctx).unwrap();
        let n = &analysis["maternalIntake"];
        assert_eq!(n["protein"], 4.0);
        assert_eq!(n["iron"], 3.0);
        assert_eq!(n["calcium"], 104.0);
        assert_eq!(n["fiber"], 4.8);
        assert_eq!(n["unknownFoods"], json!(["原味酸奶"]));
        assert_eq!(analysis["correlations"][0]["foods"], json!(["原味酸奶"]));
    }
    #[test]
    fn chronological_fever_boundary_and_independent_length_head_bands() {
        let mut ctx = baby();
        ctx["day"] = json!("2026-04-03");
        ctx["utcOffsetMinutes"] = json!(0);
        let v = analyze(&ctx).unwrap();
        assert_eq!(
            v["alerts"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|a| a["code"] == "young_infant_fever")
                .count(),
            1
        );
        let g = &v["growth"][2]["measurements"];
        assert!(g["length"]["band"].is_string());
        assert!(g["head"]["band"].is_string());
        assert!(g.get("weight").is_none());
    }
    #[test]
    fn journal_cards_accept_each_supported_kind_and_reject_invalid_fields() {
        for (kind, fields) in [
            ("meal", json!({"slot":"午餐","foods":["菠菜","自制南瓜饼"]})),
            ("growth", json!({"weight":4.5})),
            ("bottle", json!({"ml":100})),
            ("breast", json!({"minutes":10,"side":"左侧"})),
            ("breast", json!({"way":"亲喂","minutes":10,"side":"右侧"})),
            (
                "breast",
                json!({"way":"吸奶器","side":"双侧","pumpedMl":130}),
            ),
            (
                "breast",
                json!({"way":"吸奶器","side":"左侧","pumpedMl":5,"minutes":0}),
            ),
            (
                "breast",
                json!({"way":"吸奶器","side":"右侧","pumpedMl":500,"minutes":60}),
            ),
            ("poop", json!({"color":"黄金色"})),
            ("pee", json!({"urine":"清亮"})),
            ("sleep", json!({"minutes":20})),
            ("care", json!({"care":["洗澡"],"bathTemp":37})),
            ("health", json!({"sub":"量体温","temp":38})),
            (
                "inventory",
                json!({"name":"纸尿裤","brand":"品牌","cat":"纸尿裤","size":30,"unit":"片"}),
            ),
        ] {
            assert_eq!(
                action(&json!({"type":kind,"fields":fields})).unwrap()["requiresConfirmation"],
                true
            );
        }
        for (kind, fields) in [
            ("growth", json!({"weight":4.5,"length":-3})),
            ("meal", json!({"foods":[]})),
            ("breast", json!({"way":"吸奶器","side":"双侧"})),
            ("breast", json!({"way":"吸奶器","side":"双侧","pumpedMl":4})),
            (
                "breast",
                json!({"way":"吸奶器","side":"双侧","pumpedMl":501}),
            ),
            (
                "breast",
                json!({"way":"吸奶器","side":"双侧","pumpedMl":130,"minutes":61}),
            ),
            (
                "breast",
                json!({"way":"吸奶器","side":"双侧","pumpedMl":130,"minutes":-1}),
            ),
            (
                "breast",
                json!({"way":"吸奶器","side":"未知","pumpedMl":130}),
            ),
            (
                "breast",
                json!({"way":"亲喂","side":"左侧","minutes":10,"pumpedMl":130}),
            ),
            ("health", json!({"sub":"量体温","temp":44})),
            ("inventory", json!({"name":"盒"})),
            ("other", json!({})),
        ] {
            assert!(action(&json!({"type":kind,"fields":fields})).is_err());
        }
    }
}
