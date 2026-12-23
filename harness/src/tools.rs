use crate::{
    Error, Result, domain, memory,
    platform::Platform,
    store::{Family, field},
};
use serde_json::{Value, json};

fn spec(name: &str, desc: &str, properties: Value, required: &[&str]) -> Value {
    json!({"name":name,"description":desc,"inputSchema":{"type":"object","properties":properties,"required":required,"additionalProperties":false}})
}
pub fn specs() -> Vec<Value> {
    let s = json!({"type":"string"});
    let obj = json!({"type":"object"});
    vec![
        spec(
            "skill_list",
            "List installed skills, versions and triggers.",
            json!({}),
            &[],
        ),
        spec(
            "skill_view",
            "Read one skill. postpartum-diet-lactation also returns the journal's catalog food names for meal cards.",
            json!({"name":s}),
            &["name"],
        ),
        spec(
            "memory_read",
            "Read the durable family profile and notes.",
            json!({}),
            &[],
        ),
        spec(
            "memory_write",
            "Save an explicitly supported durable fact or preference. Append by default.",
            json!({"file":{"type":"string","enum":["USER.md","MEMORY.md"]},"content":s,"mode":{"type":"string","enum":["append","replace"]}}),
            &["file", "content"],
        ),
        spec(
            "memory_search",
            "Search this family’s previous conversations.",
            json!({"query":s,"limit":{"type":"integer","minimum":1,"maximum":50}}),
            &["query"],
        ),
        spec(
            "baby_context_analyze",
            "Analyze the verified active baby's journal, including deterministic feeding/milk-volume/poop forecast (day/night intervals, next & remaining today windows, single-bottle & full-day ml, poop pattern, peak windows & post-feed reflex, excluding breast-pump sessions), recent milestone text and tags, growth bands, daily totals, nutrition, exposure timing and urgent signs.",
            json!({}),
            &[],
        ),
        spec(
            "propose_journal_entry",
            "Propose a card for caregiver confirmation. moment: a caregiver's milestone or memory in text (1–1000 characters), optional tags[] (up to 8). meal: foods[] (any Chinese everyday or postpartum dish/ingredient name, catalog or custom), optional slot (0–5 or 早餐/早点/午餐/午点/晚餐/夜宵). growth: any measured subset of weight (kg), length/head (cm). bottle: ml, milk, optional side (左侧/右侧, only when milk is 瓶喂母乳), optional itemId only for an explicitly identified stock item. breast: 亲喂 with 左侧/右侧 and minutes (1–45), or way=吸奶器 with side 双侧/左侧/右侧, pumpedMl (5–500), optional minutes (0–60). poop: color. pee: urine/weight. sleep: minutes or at/end timestamps. care: care[]. health: sub+temp/vaccine/med. inventory: cat (奶粉 | 纸尿裤 | 喂养器具 | 洗护医药 | 衣物床品 | 出行大件 | 洗浴日用 | 玩具早教) + name + optional brand (required for 奶粉) + size + unit (g for 奶粉, 片 for 纸尿裤, ml/g/包/盒/支/粒/片/个 for 洗护医药, 件/套/条/双/个 for 衣物床品, 辆/台/个/套 for 出行大件, 台/个/套/片/ml/g/瓶/袋/包/条 for 喂养器具/洗浴日用, 件/套/本/个/盒/台 for 玩具早教), optional clothSize (52码–90码 for 衣物床品), consumable (bool: false for durables/appliances/vessels/cookware, true for consumables), minStock.",
            json!({"type":{"type":"string","enum":domain::KINDS},"title":s,"fields":obj}),
            &["type", "fields"],
        ),
    ]
}
pub fn pregnancy_spec() -> Value {
    spec(
        "propose_journal_entry",
        "仅提议本人核对。一次一项，多项分别调用。fields 可含明确 day (YYYY-MM-DD)、time (HH:mm)，不能猜时间、日期或单位，忽略否定。weight: value, unit kg。pressure: high, low, unit mmHg。question: text 待问医生。report: text 只摘录本次图片清晰原文，复诊日期清晰才附 followDay (YYYY-MM-DD)，模糊处留空。禁止诊断、发布或修改日程。",
        json!({"type":{"type":"string","enum":["weight","pressure","question","report"]},"fields":{"type":"object"}}),
        &["type", "fields"],
    )
}
pub const MCP_READ: &[&str] = &[
    "baby_context_analyze",
    "skill_list",
    "skill_view",
    "memory_search",
];
pub async fn execute(
    family: &Family,
    platform: &Platform,
    name: &str,
    args: &Value,
    ctx: &Value,
    sid: &str,
    actions: &mut Vec<Value>,
) -> Result<Value> {
    if !args.is_object() {
        return Err(Error::bad("Tool arguments must be an object"));
    }
    if (ctx["careScope"].is_object() && name.starts_with("memory_"))
        || (ctx["pregnancy"].is_object()
            && ctx["personal"] != true
            && name == "propose_journal_entry")
    {
        return Err(Error::forbidden());
    }
    match name {
        "skill_list" => Ok(json!(platform.index()?)),
        "skill_view" => {
            let name = field(args, "name")?;
            let mut document = json!({"name":name,"content":platform.view(name)?});
            if name == "postpartum-diet-lactation" {
                document["catalogFoods"] = json!(domain::catalog_food_names());
                document["postpartumExamples"] = domain::postpartum_food_examples();
            }
            Ok(document)
        }
        "memory_read" => memory::show(family).await,
        "memory_search" => {
            memory::search(
                family,
                field(args, "query")?,
                args["limit"].as_u64().unwrap_or(8) as usize,
            )
            .await
        }
        "memory_write" => {
            let mode = args["mode"].as_str().unwrap_or("append");
            if !matches!(mode, "append" | "replace") {
                return Err(Error::bad("Expected append or replace"));
            }
            let mut keys = platform.secrets(&family.app);
            family.protect(&mut keys);
            memory::write(
                family,
                field(args, "file")?,
                field(args, "content")?,
                mode == "append",
                sid,
                &keys,
            )
            .await
        }
        "baby_context_analyze" => domain::analyze(ctx),
        "propose_journal_entry" => {
            let (mut card, profile) = if let Some(p) = ctx.get("pregnancy") {
                (domain::pregnancy_action(args)?, p)
            } else {
                (domain::action(args)?, domain::profile(ctx)?)
            };
            if let Some(id) = profile["id"].as_str() {
                card["babyId"] = json!(id);
            }

            if !actions.contains(&card) {
                actions.push(card.clone());
            }
            Ok(card)
        }
        _ => Err(Error::bad("Unknown tool")),
    }
}
