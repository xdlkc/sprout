use crate::{App, Error, Result, domain, evolution, memory, skills, store::field};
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
            "BM25 search across previous conversations.",
            json!({"query":s,"limit":{"type":"integer","minimum":1,"maximum":50}}),
            &["query"],
        ),
        spec(
            "baby_context_analyze",
            "Analyze active baby journal: growth bands, daily totals, nutrition, exposure timing, urgent signs. Omit babyContext to use current snapshot.",
            json!({"babyContext":obj}),
            &[],
        ),
        spec(
            "propose_journal_entry",
            "Propose a card for caregiver confirmation. meal: foods[] (catalog or custom names), optional slot (0–5 or 早餐/早点/午餐/午点/晚餐/夜宵). growth: any measured subset of weight (kg), length/head (cm). bottle: ml, milk, itemId for formula. breast: 亲喂 with 左侧/右侧 and minutes (1–45), or way=吸奶器 with side 双侧/左侧/右侧, pumpedMl (5–500), optional minutes (0–60). poop: color. pee: urine/weight. sleep: minutes or at/end timestamps. care: care[]. health: sub+temp/vaccine/med. inventory: cat+brand+name+size+unit.",
            json!({"type":{"type":"string","enum":domain::KINDS},"title":s,"fields":obj}),
            &["type", "fields"],
        ),
        spec(
            "evolve_skill",
            "Propose a guarded skill document (name and description frontmatter) or reusable prompt guidance.",
            json!({"target":{"type":"string","enum":["skill","prompt"]},"name":s,"content":s,"reason":s}),
            &["content", "reason"],
        ),
    ]
}
pub const MCP_READ: &[&str] = &[
    "baby_context_analyze",
    "skill_list",
    "skill_view",
    "memory_search",
];
pub fn execute(
    app: &App,
    name: &str,
    args: &Value,
    ctx: &Value,
    sid: &str,
    actions: &mut Vec<Value>,
) -> Result<Value> {
    if !args.is_object() {
        return Err(Error::bad("Tool arguments must be an object"));
    }
    match name {
        "skill_list" => Ok(json!(skills::list(app)?)),
        "skill_view" => {
            let name = field(args, "name")?;
            let mut document = json!({"name":name,"content":skills::view(app,name)?});
            if name == "postpartum-diet-lactation" {
                document["catalogFoods"] = json!(domain::catalog_food_names());
            }
            Ok(document)
        }
        "memory_read" => memory::show(app),
        "memory_search" => memory::search(
            app,
            field(args, "query")?,
            args["limit"].as_u64().unwrap_or(8) as usize,
        ),
        "memory_write" => {
            let mode = args["mode"].as_str().unwrap_or("append");
            if !matches!(mode, "append" | "replace") {
                return Err(Error::bad("Expected append or replace"));
            }
            memory::write(
                app,
                field(args, "file")?,
                field(args, "content")?,
                mode == "append",
                sid,
            )
        }
        "baby_context_analyze" => domain::analyze(if ctx.is_object() {
            ctx
        } else {
            args.get("babyContext").unwrap_or(ctx)
        }),
        "propose_journal_entry" => {
            let mut card = domain::action(args)?;
            if let Some(id) = domain::profile(ctx)?["id"].as_str() {
                card["babyId"] = json!(id);
            }

            if !actions.contains(&card) {
                actions.push(card.clone());
            }
            Ok(card)
        }
        "evolve_skill" => evolution::propose(app, args, sid),
        _ => Err(Error::bad("Unknown tool")),
    }
}
