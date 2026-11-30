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

const EXTRA_POSTPARTUM_FOODS: &[(&str, [f64; 4], &[&str])] = &[
    // 月子汤饮
    ("花生猪蹄汤", [14.0, 1.2, 32.0, 1.1], &["nuts"]),
    ("通草排骨汤", [12.0, 0.9, 28.0, 0.2], &[]),
    ("当归生姜羊肉汤", [16.0, 2.1, 18.0, 0.3], &[]),
    ("乌鸡红枣汤", [14.0, 1.8, 22.0, 0.8], &[]),
    ("清炖鸽子汤", [15.0, 2.6, 18.0, 0.0], &[]),
    ("木瓜鲫鱼汤", [13.0, 1.1, 78.0, 0.9], &["seafood"]),
    ("木瓜牛奶炖雪蛤", [8.5, 0.4, 180.0, 1.2], &["dairy"]),
    ("莲藕排骨汤", [13.0, 1.4, 38.0, 2.6], &[]),
    ("山药排骨汤", [13.0, 1.1, 30.0, 1.2], &[]),
    ("冬瓜排骨汤", [11.0, 0.9, 26.0, 0.8], &[]),
    ("丝瓜鸡蛋汤", [7.2, 1.1, 42.0, 1.1], &["egg"]),
    ("酒酿圆子", [4.8, 0.8, 24.0, 0.9], &["egg"]),
    ("猪脚姜", [16.0, 2.2, 48.0, 0.6], &["egg"]),
    ("红糖鸡蛋水", [6.5, 1.6, 38.0, 0.0], &["egg"]),
    ("黄芪炖鸡汤", [14.0, 1.3, 18.0, 0.2], &[]),
    ("海带豆腐汤", [8.2, 1.6, 128.0, 1.8], &["soy"]),
    ("紫菜蛋花汤", [6.8, 1.5, 58.0, 0.9], &["egg"]),
    ("西红柿牛腩汤", [16.0, 2.1, 24.0, 1.4], &[]),
    ("萝卜羊肉汤", [15.0, 1.8, 26.0, 1.2], &[]),
    ("银耳莲子羹", [2.4, 0.9, 28.0, 2.8], &[]),
    ("红豆薏米水", [3.2, 1.1, 18.0, 2.4], &[]),
    ("陈皮红豆沙", [4.6, 1.5, 25.0, 3.5], &[]),
    ("黑芝麻糊", [4.2, 2.5, 160.0, 2.4], &["sesame"]),
    ("生化汤", [0.8, 0.6, 14.0, 0.2], &[]),
    // 主食粥面
    ("南瓜小米粥", [3.2, 1.2, 18.0, 1.6], &[]),
    ("红枣山药粥", [3.5, 1.3, 22.0, 1.8], &[]),
    ("黑米粥", [3.8, 1.6, 16.0, 2.2], &[]),
    ("八宝粥", [4.5, 1.5, 24.0, 2.8], &["nuts"]),
    ("紫薯粥", [2.8, 0.9, 20.0, 2.1], &[]),
    ("皮蛋瘦肉粥", [9.5, 1.6, 28.0, 0.6], &["egg"]),
    ("青菜瘦肉粥", [8.8, 1.4, 42.0, 1.2], &[]),
    ("鸡丝粥", [9.2, 1.0, 18.0, 0.6], &[]),
    ("海鲜粥", [11.5, 1.2, 48.0, 0.6], &["seafood"]),
    ("白米饭", [4.0, 0.3, 15.0, 0.6], &[]),
    ("二米饭", [4.2, 0.9, 16.0, 1.6], &[]),
    ("糙米饭", [4.5, 1.2, 18.0, 2.9], &[]),
    ("花卷", [4.2, 0.7, 16.0, 1.0], &["wheat"]),
    ("肉包", [8.5, 1.4, 24.0, 1.1], &["wheat"]),
    ("菜包", [5.2, 1.1, 45.0, 1.8], &["wheat"]),
    ("豆沙包", [5.0, 1.2, 22.0, 2.0], &["wheat"]),
    ("小笼包", [9.6, 1.5, 26.0, 0.9], &["wheat"]),
    ("水饺", [9.2, 1.4, 32.0, 1.5], &["wheat"]),
    ("馄饨", [8.4, 1.2, 28.0, 1.2], &["wheat"]),
    ("阳春面", [6.8, 1.1, 20.0, 1.8], &["wheat"]),
    ("鸡蛋面", [11.5, 1.8, 42.0, 1.9], &["wheat", "egg"]),
    ("鸡汤面", [13.0, 1.5, 28.0, 1.8], &["wheat"]),
    ("牛肉面", [16.5, 2.6, 26.0, 2.0], &["wheat"]),
    ("米粉", [3.8, 0.5, 12.0, 0.8], &[]),
    ("河粉", [3.6, 0.4, 14.0, 0.6], &[]),
    ("年糕", [3.5, 0.4, 12.0, 0.7], &[]),
    ("发糕", [4.0, 0.8, 18.0, 1.0], &["wheat"]),
    ("铁棍山药", [2.4, 0.5, 20.0, 1.6], &[]),
    // 猪牛羊肉
    ("猪里脊", [26.0, 1.5, 8.0, 0.0], &[]),
    ("猪排骨", [20.0, 1.2, 22.0, 0.0], &[]),
    ("猪蹄", [22.0, 1.1, 28.0, 0.0], &[]),
    ("猪肝", [21.0, 22.6, 10.0, 0.0], &[]),
    ("猪肚", [18.0, 1.6, 14.0, 0.0], &[]),
    ("猪腰", [16.0, 6.5, 12.0, 0.0], &[]),
    ("猪心", [17.0, 4.3, 12.0, 0.0], &[]),
    ("红烧肉", [16.0, 1.4, 12.0, 0.0], &["soy"]),
    ("牛里脊", [27.0, 2.8, 10.0, 0.0], &[]),
    ("牛腩", [22.0, 2.4, 14.0, 0.0], &[]),
    ("牛腱子", [26.0, 2.9, 12.0, 0.0], &[]),
    ("牛尾", [21.0, 2.2, 18.0, 0.0], &[]),
    ("肥牛", [18.0, 2.1, 10.0, 0.0], &[]),
    ("羊排", [21.0, 2.0, 15.0, 0.0], &[]),
    ("羊腿肉", [24.0, 2.3, 12.0, 0.0], &[]),
    // 禽蛋滋补
    ("土鸡蛋", [6.6, 1.1, 28.0, 0.0], &["egg"]),
    ("蒸水蛋", [6.5, 0.9, 30.0, 0.0], &["egg"]),
    ("荷包蛋", [6.4, 1.0, 27.0, 0.0], &["egg"]),
    ("炒鸡蛋", [7.2, 1.1, 30.0, 0.0], &["egg"]),
    ("乌鸡", [22.0, 2.1, 18.0, 0.0], &[]),
    ("老母鸡", [21.0, 1.6, 16.0, 0.0], &[]),
    ("鸡腿肉", [20.0, 1.4, 12.0, 0.0], &[]),
    ("三黄鸡", [20.5, 1.3, 14.0, 0.0], &[]),
    ("乳鸽", [23.0, 3.8, 18.0, 0.0], &[]),
    ("老鸭", [19.5, 2.2, 14.0, 0.0], &[]),
    ("鹅肉", [20.0, 2.5, 13.0, 0.0], &[]),
    ("花胶", [28.0, 1.2, 35.0, 0.0], &["seafood"]),
    ("燕窝", [4.5, 0.4, 18.0, 0.0], &[]),
    ("海参", [16.5, 1.8, 68.0, 0.0], &["seafood"]),
    // 鱼虾水产
    ("鲈鱼", [20.0, 0.8, 56.0, 0.0], &["seafood"]),
    ("银鳕鱼", [18.5, 0.5, 18.0, 0.0], &["seafood"]),
    ("黄花鱼", [18.0, 0.9, 42.0, 0.0], &["seafood"]),
    ("鲳鱼", [18.5, 0.8, 38.0, 0.0], &["seafood"]),
    ("草鱼", [17.5, 0.8, 38.0, 0.0], &["seafood"]),
    ("黑鱼", [19.5, 1.1, 62.0, 0.0], &["seafood"]),
    ("鲤鱼", [17.6, 1.0, 50.0, 0.0], &["seafood"]),
    ("明虾", [20.5, 0.8, 68.0, 0.0], &["seafood"]),
    ("虾仁", [19.0, 0.7, 55.0, 0.0], &["seafood"]),
    ("河虾", [18.5, 1.2, 120.0, 0.0], &["seafood"]),
    ("扇贝", [14.0, 2.6, 52.0, 0.0], &["seafood"]),
    ("生蚝", [11.0, 4.5, 65.0, 0.0], &["seafood"]),
    ("鲍鱼", [15.0, 2.2, 48.0, 0.0], &["seafood"]),
    ("蛤蜊", [11.5, 3.8, 72.0, 0.0], &["seafood"]),
    ("鱿鱼", [17.0, 0.9, 28.0, 0.0], &["seafood"]),
    ("海带", [1.2, 0.9, 62.0, 1.8], &[]),
    ("裙带菜", [1.8, 1.4, 96.0, 2.2], &[]),
    ("紫菜", [2.6, 2.1, 78.0, 1.6], &[]),
    // 豆奶制品
    ("温牛奶", [6.6, 0.1, 220.0, 0.0], &["dairy"]),
    ("孕妇奶粉", [7.8, 3.2, 280.0, 0.8], &["dairy"]),
    ("黑豆浆", [6.8, 1.4, 42.0, 1.6], &["soy"]),
    ("嫩豆腐", [7.5, 1.1, 88.0, 0.6], &["soy"]),
    ("千张", [16.0, 2.4, 160.0, 1.2], &["soy"]),
    ("腐竹", [18.0, 2.5, 150.0, 1.0], &["soy"]),
    ("豆干", [15.0, 2.1, 180.0, 1.2], &["soy"]),
    ("毛豆", [11.0, 2.3, 68.0, 4.0], &["soy"]),
    ("豌豆", [6.2, 1.5, 25.0, 4.5], &[]),
    ("鹰嘴豆", [8.8, 2.6, 48.0, 5.8], &[]),
    // 时令蔬菜
    ("菜心", [1.6, 1.2, 92.0, 1.6], &[]),
    ("上海青", [1.5, 1.1, 98.0, 1.4], &[]),
    ("花椰菜", [2.1, 0.7, 28.0, 2.2], &[]),
    ("芥蓝", [2.2, 1.1, 118.0, 2.0], &[]),
    ("空心菜", [2.0, 1.8, 95.0, 1.9], &[]),
    ("苋菜", [2.5, 2.9, 150.0, 2.1], &[]),
    ("茼蒿", [1.8, 1.6, 68.0, 1.7], &[]),
    ("芹菜", [1.0, 0.8, 48.0, 1.8], &[]),
    ("韭菜", [2.1, 1.5, 42.0, 2.2], &[]),
    ("大白菜", [1.3, 0.5, 50.0, 1.1], &[]),
    ("包菜", [1.4, 0.5, 45.0, 1.6], &[]),
    ("荷兰豆", [2.8, 1.2, 42.0, 2.4], &[]),
    ("四季豆", [2.0, 1.1, 44.0, 2.5], &[]),
    ("豆芽", [2.6, 0.9, 24.0, 1.6], &["soy"]),
    ("西葫芦", [0.9, 0.4, 18.0, 1.0], &[]),
    ("苦瓜", [1.0, 0.6, 16.0, 1.8], &[]),
    ("西红柿", [0.9, 0.4, 10.0, 1.2], &[]),
    ("彩椒", [1.1, 0.5, 14.0, 1.8], &[]),
    // 菌菇根茎
    ("白萝卜", [0.8, 0.4, 28.0, 1.4], &[]),
    ("茭白", [1.4, 0.5, 12.0, 1.9], &[]),
    ("竹笋", [2.4, 0.6, 14.0, 2.8], &[]),
    ("莴笋", [1.0, 0.6, 22.0, 1.3], &[]),
    ("洋葱", [1.1, 0.5, 24.0, 1.7], &[]),
    ("百合", [3.2, 0.8, 16.0, 1.8], &[]),
    ("平菇", [2.0, 0.8, 8.0, 2.3], &[]),
    ("金针菇", [2.4, 1.1, 6.0, 2.7], &[]),
    ("杏鲍菇", [1.8, 0.6, 8.0, 2.4], &[]),
    ("茶树菇", [2.8, 1.4, 14.0, 3.2], &[]),
    ("松茸", [2.6, 1.2, 10.0, 2.9], &[]),
    ("竹荪", [2.5, 1.1, 15.0, 3.0], &[]),
    ("猴头菇", [2.7, 1.3, 12.0, 2.8], &[]),
    // 温和水果 & 坚果加餐
    ("熟苹果", [0.3, 0.2, 6.0, 2.2], &[]),
    ("奇异果", [1.1, 0.3, 34.0, 3.0], &[]),
    ("车厘子", [1.1, 0.4, 13.0, 2.1], &[]),
    ("沃柑", [0.9, 0.2, 36.0, 2.0], &[]),
    ("柚子", [0.8, 0.2, 24.0, 1.6], &[]),
    ("雪梨", [0.4, 0.2, 9.0, 3.0], &[]),
    ("水蜜桃", [0.9, 0.3, 6.0, 1.5], &[]),
    ("哈密瓜", [0.6, 0.2, 12.0, 0.9], &[]),
    ("芒果", [0.7, 0.2, 10.0, 1.6], &[]),
    ("桂圆", [1.2, 0.6, 14.0, 1.1], &[]),
    ("荔枝", [0.8, 0.4, 8.0, 1.0], &[]),
    ("核桃仁", [2.4, 0.5, 16.0, 1.1], &["nuts"]),
    ("腰果", [3.0, 1.1, 12.0, 0.9], &["nuts"]),
    ("开心果", [3.4, 0.8, 22.0, 1.8], &["nuts"]),
    ("松子", [2.8, 1.0, 14.0, 1.5], &["nuts"]),
    ("板栗", [2.4, 0.8, 18.0, 2.6], &["nuts"]),
    ("枸杞", [1.2, 0.9, 18.0, 1.6], &[]),
    ("全麦饼干", [3.2, 0.9, 24.0, 2.2], &["wheat"]),
    ("苏打饼干", [2.8, 0.5, 18.0, 0.8], &["wheat"]),
    ("蒸蛋糕", [5.4, 0.9, 32.0, 0.5], &["wheat", "egg", "dairy"]),
    ("麦芽水", [0.4, 0.2, 8.0, 0.3], &["wheat"]),
    // Synced 1:1 with miniprogram/utils/food-catalog.js
    ("黑鱼豆腐汤", [15.0, 1.1, 88.0, 0.4], &["seafood", "soy"]),
    ("四神汤", [5.5, 0.9, 24.0, 1.8], &[]),
    ("炒米茶", [0.8, 0.3, 8.0, 0.4], &[]),
    ("三鲜水饺", [10.5, 1.4, 42.0, 1.4], &["wheat", "seafood", "egg"]),
    ("鲜虾云吞", [11.0, 1.3, 45.0, 1.2], &["wheat", "seafood"]),
    ("米粉米线", [4.2, 0.6, 12.0, 0.8], &[]),
    ("猪肉末", [21.0, 1.3, 10.0, 0.0], &[]),
    ("梅花肉", [18.0, 1.2, 8.0, 0.0], &[]),
    ("猪血", [13.0, 8.7, 6.0, 0.0], &[]),
    ("番茄炒蛋", [7.5, 1.2, 35.0, 1.0], &["egg"]),
    ("鸡翅", [19.0, 1.1, 14.0, 0.0], &[]),
    ("鸡肝", [16.7, 9.6, 10.0, 0.0], &[]),
    ("山药蒸蛋", [8.5, 1.2, 36.0, 0.8], &["egg"]),
    ("石斑鱼", [19.0, 0.6, 48.0, 0.0], &["seafood"]),
    ("墨鱼", [16.0, 0.9, 32.0, 0.0], &["seafood"]),
    ("妈妈奶粉", [8.2, 2.5, 280.0, 0.0], &["dairy"]),
    ("豇豆", [2.4, 1.0, 27.0, 2.3], &[]),
    ("鲜冬菇", [2.6, 0.6, 5.0, 3.1], &[]),
    ("橘子", [0.8, 0.2, 32.0, 1.6], &[]),
    ("蒸雪梨", [0.4, 0.2, 10.0, 2.8], &[]),
    ("桑葚干", [1.4, 1.8, 22.0, 2.0], &[]),
    ("葡萄干", [0.8, 0.6, 15.0, 1.6], &[]),
    ("蔓越莓干", [0.3, 0.3, 6.0, 1.8], &[]),
    ("鸡蛋仔", [5.2, 0.8, 36.0, 0.5], &["wheat", "egg", "dairy"]),
    ("藕粉", [0.4, 0.5, 12.0, 0.6], &[]),
];

const EXTRA_EXPOSURE_ALIASES: &[&str] = &[
    "花胶",
    "鱼胶",
    "黑鱼",
    "生鱼汤",
    "黄花鱼",
    "鲳鱼",
    "鲍鱼",
    "蛤蜊",
    "花甲",
    "墨鱼",
    "鱿鱼",
    "河虾",
    "土鸡蛋",
    "荷包蛋",
    "猪脚姜",
    "酒酿圆子",
    "醪糟鸡蛋",
    "孕妇奶粉",
    "哺乳期奶粉",
    "黑豆浆",
    "嫩豆腐",
    "千张",
    "百叶",
    "腰果",
    "开心果",
    "松子",
];

static CATALOG: LazyLock<Catalog> = LazyLock::new(|| {
    let mut c: Catalog = serde_json::from_str(include_str!("../data/nutrients.json")).unwrap();
    for &(name, nutrients, allergens) in EXTRA_POSTPARTUM_FOODS {
        c.foods.entry(name.into()).or_insert_with(|| Serving {
            nutrients,
            allergens: allergens.iter().map(|s| (*s).into()).collect(),
        });
    }
    for &alias in EXTRA_EXPOSURE_ALIASES {
        c.exposure_aliases.insert(alias.into());
    }
    c
});

pub fn catalog_food_names() -> Vec<&'static str> {
    let mut names: Vec<_> = CATALOG.foods.keys().map(String::as_str).collect();
    names.sort_unstable();
    names
}

pub fn postpartum_food_examples() -> Value {
    json!({
        "月子汤饮": ["鲫鱼豆腐汤", "花生猪蹄汤", "通草排骨汤", "乌鸡红枣汤", "莲藕排骨汤", "山药排骨汤", "丝瓜鸡蛋汤", "五红汤", "酒酿圆子", "猪脚姜"],
        "主食粥面": ["小米粥", "南瓜小米粥", "红枣山药粥", "杂粮饭", "白米饭", "糙米饭", "山药面", "鸡汤面", "水饺", "馄饨", "红薯", "铁棍山药"],
        "猪牛羊肉": ["猪里脊", "猪排骨", "猪蹄", "猪肝", "猪肚", "牛肉", "牛腩", "牛腱子", "羊肉", "羊排"],
        "禽蛋滋补": ["土鸡蛋", "蒸水蛋", "虾仁蒸蛋", "乌鸡", "老母鸡", "鸡胸肉", "乳鸽", "鸭肉", "花胶", "海参"],
        "鱼虾水产": ["清蒸鲈鱼", "鲫鱼", "银鳕鱼", "三文鱼", "黄花鱼", "黑鱼", "基围虾", "虾仁", "扇贝", "海带", "裙带菜"],
        "豆奶制品": ["纯牛奶", "温牛奶", "无糖酸奶", "孕妇奶粉", "豆浆", "黑豆浆", "北豆腐", "嫩豆腐", "千张", "腐竹"],
        "时令蔬菜与菌菇": ["菠菜", "油麦菜", "菜心", "西兰花", "苋菜", "丝瓜", "莲藕", "胡萝卜", "香菇", "黑木耳", "银耳", "猴头菇"],
        "温和水果与加餐": ["苹果热吃", "香蕉", "木瓜", "猕猴桃", "蓝莓", "樱桃", "蒸梨", "红枣", "核桃仁", "黑芝麻", "板栗", "全麦饼干"]
    })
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

pub const INVENTORY_KINDS: [&str; 8] = [
    "奶粉",
    "纸尿裤",
    "喂养器具",
    "洗护医药",
    "衣物床品",
    "出行大件",
    "洗浴日用",
    "玩具早教",
];

pub fn default_inventory_unit(cat: &str) -> &'static str {
    match cat {
        "奶粉" => "g",
        "纸尿裤" => "片",
        "洗护医药" => "ml",
        "衣物床品" | "玩具早教" => "件",
        "出行大件" => "辆",
        _ => "个",
    }
}

fn default_inventory_size(cat: &str) -> f64 {
    match cat {
        "奶粉" => 800.0,
        "纸尿裤" => 68.0,
        "洗护医药" => 300.0,
        _ => 1.0,
    }
}

fn valid_inventory_unit(cat: &str, unit: &str) -> bool {
    let u = unit.trim();
    if u.is_empty() || u.chars().count() > 8 || u.chars().any(char::is_control) {
        return false;
    }
    match cat {
        "奶粉" => u == "g",
        "纸尿裤" => u == "片",
        _ => true,
    }
}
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
            "clothSize",
            "clothingSize",
            "consumable",
            "minStock",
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
            "eczema" | "rash" | "red" | "private" | "consumable" => value.is_boolean(),
            "slot" => {
                matches!(
                    value.as_str(),
                    Some("早餐" | "早点" | "午餐" | "午点" | "晚餐" | "夜宵")
                ) || value.as_u64().is_some_and(|n| n < 6)
            }
            "ml" | "pumpedMl" | "minutes" | "weight" | "length" | "head" | "temp" | "bathTemp"
            | "qty" | "size" | "remaining" | "water" | "maxWeight" | "minStock" | "ratio"
            | "scoop" | "price"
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
                && e["foods"].as_array().is_some_and(|a| {
                    a.len() <= 32
                        && a.iter().all(|s| {
                            s.as_str().is_some_and(|f| {
                                let t = f.trim();
                                (1..=64).contains(&t.chars().count())
                                    && !t.chars().any(char::is_control)
                            })
                        })
                })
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
            let cat = e["cat"].as_str().unwrap_or("");
            let eff_size = e
                .get("size")
                .and_then(Value::as_f64)
                .unwrap_or_else(|| default_inventory_size(cat));
            let brand_ok = if cat == "奶粉" {
                nonempty("brand")
            } else {
                e.get("brand").is_none_or(Value::is_string)
            };
            brand_ok
                && nonempty("name")
                && INVENTORY_KINDS.contains(&cat)
                && (e.get("size").is_none() || range("size", 0.1, 1_000_000.))
                && e.get("unit")
                    .is_none_or(|u| u.as_str().is_some_and(|s| valid_inventory_unit(cat, s)))
                && [
                    ("maxWeight", 1., 50.),
                    ("scoop", 0.1, 100.),
                    ("ratio", 0.1, 1000.),
                    ("temp", 1., 100.),
                    ("price", 0., 1_000_000.),
                ]
                .iter()
                .all(|(k, lo, hi)| e.get(*k).is_none() || range(k, *lo, *hi))
                && e.get("qty")
                    .is_none_or(|n| n.as_u64().is_some_and(|n| (1..=9999).contains(&n)))
                && e.get("remaining").is_none_or(|_| {
                    range("remaining", 0., eff_size * e["qty"].as_f64().unwrap_or(1.))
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
    if kind == "meal"
        && let Some(foods) = e["foods"].as_array()
    {
        let mut cleaned = Vec::new();
        for food in foods {
            let food = food.as_str().unwrap().trim();
            if !cleaned.contains(&food) {
                cleaned.push(food);
            }
        }
        fields["foods"] = json!(cleaned);
    }
    if kind == "inventory" {
        let cat = e["cat"].as_str().unwrap();
        let unit = e["unit"]
            .as_str()
            .map(str::trim)
            .unwrap_or_else(|| default_inventory_unit(cat));
        let size = e["size"]
            .as_f64()
            .unwrap_or_else(|| default_inventory_size(cat));
        fields["brand"] = json!(e["brand"].as_str().unwrap_or("").trim());
        fields["unit"] = json!(unit);
        fields["size"] = json!(size);
        if fields.get("remaining").is_none() {
            fields["remaining"] = json!(size * e["qty"].as_f64().unwrap_or(1.));
        }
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

    #[test]
    fn all_eight_inventory_categories_units_and_expanded_postpartum_meals_validate_cleanly() {
        assert_eq!(
            INVENTORY_KINDS,
            [
                "奶粉",
                "纸尿裤",
                "喂养器具",
                "洗护医药",
                "衣物床品",
                "出行大件",
                "洗浴日用",
                "玩具早教",
            ]
        );
        for (cat, brand, name, size, unit, expected_unit) in [
            ("奶粉", "爱他美", "1段配方奶粉", Some(800.0), Some("g"), "g"),
            (
                "纸尿裤",
                "好奇",
                "小森林纸尿裤",
                Some(68.0),
                Some("片"),
                "片",
            ),
            ("喂养器具", "贝亲", "玻璃奶瓶", Some(1.0), Some("个"), "个"),
            ("洗护医药", "妙思乐", "婴儿润肤乳", Some(300.0), None, "ml"),
            (
                "衣物床品",
                "全棉时代",
                "59码纯棉连体衣",
                None,
                Some("件"),
                "件",
            ),
            (
                "出行大件",
                "好孩子",
                "高景观婴儿推车",
                Some(1.0),
                Some("辆"),
                "辆",
            ),
            ("出行大件", "Cybex", "安全座椅", Some(1.0), Some("台"), "台"),
            ("洗浴日用", "Babycare", "婴儿折叠澡盆", None, None, "个"),
            (
                "玩具早教",
                "曼龙",
                "黑白视觉激发卡",
                Some(1.0),
                Some("套"),
                "套",
            ),
        ] {
            let mut fields = json!({"cat": cat, "brand": brand, "name": name});
            if let Some(s) = size {
                fields["size"] = json!(s);
            }
            if let Some(u) = unit {
                fields["unit"] = json!(u);
            }
            let card = action(&json!({"type": "inventory", "fields": fields})).unwrap();
            assert_eq!(card["fields"]["cat"], cat);
            assert_eq!(card["fields"]["unit"], expected_unit);
            assert!(card["fields"]["remaining"].as_f64().unwrap() > 0.0);
        }

        let unbranded_tub = action(&json!({
            "type": "inventory",
            "fields": {"cat": "洗浴日用", "name": "婴儿折叠澡盆", "qty": 1, "unit": "个"}
        }))
        .unwrap();
        assert_eq!(unbranded_tub["fields"]["brand"], "");
        let clothes_card = action(&json!({
            "type": "inventory",
            "fields": {"cat": "衣物床品", "name": "纯棉连体衣", "clothSize": "59码", "qty": 4, "unit": "件"}
        }))
        .unwrap();
        assert_eq!(clothes_card["fields"]["clothSize"], "59码");

        // Invalid inventory categories or units are rejected
        for invalid in [
            json!({"cat": "未知品类", "brand": "好孩子", "name": "推车", "size": 1, "unit": "辆"}),
            json!({"cat": "奶粉", "brand": "爱他美", "name": "1段", "size": 800, "unit": "罐"}),
            json!({"cat": "纸尿裤", "brand": "好奇", "name": "NB", "size": 68, "unit": "包"}),
            json!({"cat": "出行大件", "brand": "好孩子", "name": "推车", "size": 1, "unit": "超长非法单位字符串"}),
        ] {
            assert!(action(&json!({"type": "inventory", "fields": invalid})).is_err());
        }

        // Expanded catalog has 200+ Chinese everyday & postpartum foods, and meal action accepts any custom dish
        let foods = catalog_food_names();
        assert!(
            foods.len() >= 200,
            "expected >= 200 catalog foods, got {}",
            foods.len()
        );
        for expected in [
            "花生猪蹄汤",
            "通草排骨汤",
            "南瓜小米粥",
            "猪肝",
            "清炖鸽子汤",
            "黑鱼",
            "苋菜",
            "猴头菇",
            "车厘子",
            "核桃仁",
        ] {
            assert!(foods.contains(&expected), "missing {expected}");
        }
        let custom_meal = action(&json!({
            "type": "meal",
            "fields": {
                "slot": "午餐",
                "foods": [" 客家娘酒鸡 ", "潮汕牛肉丸粿条", "清炒丝瓜", "客家娘酒鸡"]
            }
        }))
        .unwrap();
        assert_eq!(
            custom_meal["fields"]["foods"],
            json!(["客家娘酒鸡", "潮汕牛肉丸粿条", "清炒丝瓜"])
        );
    }
}
