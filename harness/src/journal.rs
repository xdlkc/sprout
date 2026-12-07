//! Builds the model's view of one verified baby. Revision paths match workspace.js.
use crate::{Result, domain};
use chrono::{Days, FixedOffset, NaiveDate, TimeZone};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

const ITEM: &[&str] = &[
    "id",
    "cat",
    "brand",
    "name",
    "size",
    "unit",
    "qty",
    "remaining",
    "diaperSize",
    "clothSize",
    "consumable",
    "minStock",
    "maxWeight",
    "ratio",
    "scoop",
    "temp",
    "price",
    "opened",
    "openDate",
];

fn pick(row: &Value, fields: &[&str]) -> Value {
    let mut selected = Map::new();
    for &field in fields {
        if let Some(v) = row.get(field) {
            let scalar = |v: &Value| v.is_string() || v.is_number() || v.is_boolean();
            if scalar(v) || v.as_array().is_some_and(|a| a.iter().all(scalar)) {
                selected.insert(field.into(), v.clone());
            }
        }
    }
    Value::Object(selected)
}

fn record(row: &Value, zone: FixedOffset, first: i64, end: i64) -> Option<(i64, Value)> {
    let kind = row["type"].as_str()?;
    let at = domain::at(row, zone)?;
    if at >= end
        || at < first
            && kind != "growth"
            && !(kind == "sleep" && row["end"].as_i64().is_some_and(|n| n > first))
    {
        return None;
    }
    let fields: &[&str] = match kind {
        "growth" => &["weight", "length", "head"],
        "moment" => &["text", "tags"],
        "breast" => &["way", "side", "drained", "minutes", "pumpedMl"],
        "bottle" => &["ml", "milk", "side", "flags", "itemId"],
        "sleep" => &["minutes", "end", "method"],
        "poop" => &["color", "texture", "amount", "private"],
        "pee" => &["urine", "weight", "red"],
        "care" => &["care", "bathTemp"],
        "health" => &[
            "sub", "temp", "med", "vaccine", "dose", "rash", "eczema", "site", "reaction",
        ],
        "meal" => &["foods", "slot", "status", "water"],
        _ => return None,
    };
    let mut out = pick(row, fields);
    out["type"] = json!(kind);
    out["at"] = json!(at);
    if let Some(id) = row["id"].as_str() {
        out["id"] = json!(id);
    }
    if let Some(n) = row["duration"].as_u64() {
        out["duration"] = json!(n);
    }
    if let Some(segs) = row["segments"].as_array() {
        out["segments"] = json!(
            segs.iter()
                .filter_map(|s| Some([s.get(0)?.as_i64()?, s.get(1)?.as_i64()?]))
                .collect::<Vec<_>>()
        );
    }
    Some((at, out))
}

struct Draft<'a> {
    baby_id: &'a str,
    server: &'a Value,
    local: &'a Value,
}

impl Draft<'_> {
    fn rows<'a>(&self, kind: &str, saved: &'a Value, draft: &'a Value) -> Vec<&'a Value> {
        let mut selected = BTreeMap::new();
        for row in saved.as_array().into_iter().flatten() {
            if let Some(id) = row["id"].as_str() {
                selected.insert(id, row);
            }
        }
        for row in draft.as_array().into_iter().flatten() {
            let Some(id) = row["id"].as_str() else {
                continue;
            };
            let key = format!("{}/{kind}/{id}", self.baby_id);
            let saved_version = selected
                .get(id)
                .and_then(|r| r["updatedAt"].as_u64())
                .or(self.server[&key]["updatedAt"].as_u64());
            if saved_version.is_none_or(|n| row["updatedAt"].as_u64().unwrap_or(0) > n) {
                selected.insert(id, row);
            }
        }
        selected.retain(|id, row| {
            let key = format!("{}/{kind}/{id}", self.baby_id);
            let deleted = &self.local[&key];
            row["deleted"] != true
                && !(deleted["deleted"] == true
                    && deleted["updatedAt"].as_u64() > row["updatedAt"].as_u64())
        });
        selected.into_values().collect()
    }

    fn day_value<'a>(&self, kind: &str, id: &str, saved: &'a Value, local: &'a Value) -> &'a Value {
        let key = format!("{}/{kind}/{id}", self.baby_id);
        let remote_rev = &self.server[&key];
        let local_rev = &self.local[&key];
        if local_rev["updatedAt"].as_u64() > remote_rev["updatedAt"].as_u64()
            || (saved.is_null() && remote_rev.is_null())
        {
            if local_rev["deleted"] == true {
                return &Value::Null;
            }
            if !local.is_null() {
                return local;
            }
        }
        saved
    }
}

pub(crate) fn project(
    baby: &Value,
    revisions: &Value,
    draft: &Value,
    selected: Option<&str>,
    offset: Option<i64>,
) -> Result<Value> {
    let mut ctx = json!({"baby":domain::profile_digest(baby),"day":selected.or(draft["day"].as_str()),"utcOffsetMinutes":offset.unwrap_or(480)});
    let (zone, day) = domain::journal_date(&ctx)?;
    let first = day
        .checked_sub_days(Days::new(6))
        .ok_or_else(|| crate::Error::bad("Invalid journal date"))?;
    let midnight = |d: NaiveDate| {
        zone.from_local_datetime(&d.and_hms_opt(0, 0, 0).unwrap())
            .single()
            .unwrap()
            .timestamp_millis()
    };
    let end = midnight(day) + 86_400_000;
    let patch = Draft {
        baby_id: baby["id"].as_str().unwrap_or(""),
        server: revisions,
        local: &draft["revisions"],
    };
    let mut records: Vec<_> = patch
        .rows("record", &baby["records"], &draft["records"])
        .into_iter()
        .filter_map(|r| {
            let lower = if matches!(r["type"].as_str(), Some("bottle" | "breast" | "poop")) {
                day.checked_sub_days(Days::new(13))?
            } else {
                first
            };
            record(r, zone, midnight(lower), end)
        })
        .collect();
    records.sort_by_key(|(at, _)| *at);
    ctx["records"] = json!(records.into_iter().map(|(_, row)| row).collect::<Vec<_>>());
    ctx["inventory"] = json!(
        patch
            .rows("item", &baby["items"], &draft["inventory"])
            .into_iter()
            .map(|item| pick(item, ITEM))
            .collect::<Vec<_>>()
    );
    let mut days = Map::new();
    for date in first.iter_days().take(7) {
        let date = date.to_string();
        let saved = &baby["days"][&date];
        let local = &draft["days"][&date];
        if saved.is_null() && local.is_null() {
            continue;
        }
        let water = patch
            .day_value("water", &date, &saved["water"], &local["water"])
            .as_u64()
            .unwrap_or(0);
        let meals: Vec<_> = (0..6)
            .map(|slot| {
                let slot_id = format!("{date}:{slot}");
                pick(
                    patch.day_value(
                        "meal",
                        &slot_id,
                        &saved["meals"][slot],
                        &local["meals"][slot],
                    ),
                    &["time", "foods", "status"],
                )
            })
            .collect();
        days.insert(date, json!({"water":water,"meals":meals}));
    }
    ctx["days"] = Value::Object(days);
    ctx["day"] = json!(day);
    Ok(ctx)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn forecast_projects_fourteen_days_but_general_records_keep_seven() {
        let mut rows = Vec::new();
        for (i, date) in ["2026-06-01", "2026-06-03", "2026-06-06"]
            .iter()
            .enumerate()
        {
            for (kind, extra) in [
                ("bottle", json!({"milk":"瓶喂母乳","ml":90,"side":"左侧"})),
                ("breast", json!({"minutes":15})),
                ("poop", json!({"color":"黄色"})),
                ("health", json!({"temp":38.5})),
                ("growth", json!({"weight":4.0})),
            ] {
                let mut row = extra;
                row["id"] = json!(format!("{kind}{i}"));
                row["type"] = json!(kind);
                row["day"] = json!(date);
                row["time"] = json!("10:00");
                rows.push(row);
            }
        }
        rows.push(json!({"id":"old","type":"bottle","ml":90,"day":"2026-05-31"}));
        let baby = json!({"id":"b","birth":"2026-05-01","records":rows});
        let ctx = project(&baby, &Value::Null, &Value::Null, Some("2026-06-14"), None).unwrap();
        assert_eq!(ctx["records"].as_array().unwrap().len(), 12);
        assert_eq!(
            ctx["records"]
                .as_array()
                .unwrap()
                .iter()
                .find(|r| r["type"] == "bottle")
                .unwrap()["side"],
            "左侧"
        );
        let analysis = domain::analyze(&ctx).unwrap();
        assert_eq!(analysis["forecast"]["poop"]["sampleCount"], 3);
        assert_eq!(analysis["forecast"]["feeding"]["sampleCount"], 6);
        assert_eq!(analysis["daily"]["feedingCount"], 0);
        assert!(analysis["alerts"].as_array().unwrap().is_empty());
        assert_eq!(analysis["growth"].as_array().unwrap().len(), 3);
    }
}
