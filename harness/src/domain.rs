//! The packaged tables match the Mini-Program's who-data.js (WHO monthly field tables)
//! and the 100 reference servings in food-catalog.js (meals catalog 2445517).
//! Free-text aliases can flag exposure timing. Only catalog servings have nutrient estimates.
use crate::{Error, Result, store::field};
use chrono::{
    DateTime, Datelike, Days, FixedOffset, Local, Months, NaiveDate, TimeZone, Timelike, Utc,
};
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
    (
        "三鲜水饺",
        [10.5, 1.4, 42.0, 1.4],
        &["wheat", "seafood", "egg"],
    ),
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
#[derive(Clone, Copy)]
struct FeedSample {
    ts: i64,
    end_ts: i64,
    day: NaiveDate,
    bottle_ml: Option<f64>,
}
#[derive(Clone, Copy)]
struct PoopSample {
    ts: i64,
    day: NaiveDate,
}
fn recency_weight(sample_day: NaiveDate, day: NaiveDate) -> f64 {
    let age = (day - sample_day).num_days();
    if age <= 2 {
        3.0
    } else if age <= 6 {
        2.0
    } else {
        1.0
    }
}
fn round_step(v: f64, step: i64) -> i64 {
    ((v / step as f64).round() as i64) * step
}
fn percentile_sorted(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    if sorted.len() == 1 {
        return sorted[0];
    }
    let idx = p * (sorted.len() - 1) as f64;
    let lo = idx.floor() as usize;
    let hi = idx.ceil() as usize;
    sorted[lo] + (sorted[hi] - sorted[lo]) * idx.fract()
}
fn winsorize_weighted(items: &mut [(f64, f64)]) {
    if items.len() < 4 {
        return;
    }
    let mut sorted: Vec<f64> = items.iter().map(|x| x.0).collect();
    sorted.sort_by(f64::total_cmp);
    let q1 = percentile_sorted(&sorted, 0.25);
    let q3 = percentile_sorted(&sorted, 0.75);
    let iqr = (q3 - q1).max(15.0);
    let min_bound = (q1 - 1.5 * iqr).max(25.0);
    let max_bound = (q3 + 1.5 * iqr).min(660.0);
    for item in items {
        item.0 = item.0.clamp(min_bound, max_bound);
    }
}
fn weighted_mean(items: &[(f64, f64)]) -> Option<f64> {
    if items.is_empty() {
        return None;
    }
    let (sum_vw, sum_w) = items
        .iter()
        .fold((0.0, 0.0), |(sv, sw), &(v, w)| (sv + v * w, sw + w));
    (sum_w > 0.0).then_some(sum_vw / sum_w)
}
fn hhmm(ts: i64, zone: FixedOffset) -> String {
    let dt = zone.timestamp_millis_opt(ts).single().unwrap();
    format!("{:02}:{:02}", dt.hour(), dt.minute())
}
fn local_hour(ts: i64, zone: FixedOffset) -> u32 {
    zone.timestamp_millis_opt(ts).single().unwrap().hour()
}
fn is_daytime_hour(hour: u32) -> bool {
    (6..=21).contains(&hour)
}
fn compute_forecast(
    zone: FixedOffset,
    day: NaiveDate,
    lo: i64,
    birth: Option<NaiveDate>,
    earliest_care_day: Option<NaiveDate>,
    mut feeds: Vec<FeedSample>,
    mut poops: Vec<PoopSample>,
) -> Value {
    let hi = lo + 24 * HOUR;
    feeds.sort_by_key(|f| f.ts);
    poops.sort_by_key(|p| p.ts);

    let feed_count = feeds.len();
    let feeding_ready = feed_count >= 2;
    let age_days = birth.map(|b| (day - b).num_days().max(0)).unwrap_or(60);
    let (default_day_min, default_night_min) = if age_days < 30 {
        (150_i64, 180_i64)
    } else if age_days <= 90 {
        (180, 240)
    } else if age_days <= 180 {
        (210, 300)
    } else {
        (240, 360)
    };

    let raw_intervals: Vec<(f64, f64, bool)> = feeds
        .windows(2)
        .filter_map(|pair| {
            let mins = (pair[1].ts - pair[0].ts) as f64 / 60_000.0;
            (25.0..=660.0).contains(&mins).then(|| {
                (
                    mins,
                    recency_weight(pair[1].day, day),
                    is_daytime_hour(local_hour(pair[0].ts, zone)),
                )
            })
        })
        .collect();

    let mut day_iv: Vec<(f64, f64)> = raw_intervals
        .iter()
        .filter(|x| x.2)
        .map(|&(m, w, _)| (m, w))
        .collect();
    let mut night_iv: Vec<(f64, f64)> = raw_intervals
        .iter()
        .filter(|x| !x.2)
        .map(|&(m, w, _)| (m, w))
        .collect();
    winsorize_weighted(&mut day_iv);
    winsorize_weighted(&mut night_iv);
    let mut all_iv = Vec::with_capacity(day_iv.len() + night_iv.len());
    all_iv.extend_from_slice(&day_iv);
    all_iv.extend_from_slice(&night_iv);

    let typical_interval_min = if feeding_ready {
        weighted_mean(&all_iv)
            .map(|m| m.round() as i64)
            .unwrap_or(default_day_min)
    } else {
        default_day_min
    };
    let day_interval_min = if feeding_ready {
        weighted_mean(&day_iv)
            .map(|m| m.round() as i64)
            .unwrap_or(typical_interval_min)
    } else {
        default_day_min
    };
    let night_interval_min = if feeding_ready {
        weighted_mean(&night_iv)
            .map(|m| m.round() as i64)
            .unwrap_or_else(|| default_night_min.max(day_interval_min))
    } else {
        default_night_min
    };

    let half_win_min = if raw_intervals.len() >= 2 {
        let mut sorted: Vec<f64> = raw_intervals.iter().map(|x| x.0).collect();
        sorted.sort_by(f64::total_cmp);
        let med = percentile_sorted(&sorted, 0.5);
        let mut devs: Vec<f64> = sorted.iter().map(|v| (v - med).abs()).collect();
        devs.sort_by(f64::total_cmp);
        let mad = percentile_sorted(&devs, 0.5);
        round_step((mad * 1.4826).max(15.0), 5).clamp(15, 30)
    } else {
        15
    };

    let step_feed = |ts: i64| -> i64 {
        let mins = if is_daytime_hour(local_hour(ts, zone)) {
            day_interval_min
        } else {
            night_interval_min
        };
        ts + mins * 60_000
    };
    let fmt_window = |center: i64| -> String {
        format!(
            "{}–{}",
            hhmm(center - half_win_min * 60_000, zone),
            hhmm(center + half_win_min * 60_000, zone)
        )
    };

    let last_feed_time = feeds.last().map(|f| hhmm(f.ts, zone));
    let mut first_next_ts = None;
    let mut predicted_next_window = None;
    let mut predicted_remaining_windows = Vec::new();
    if feeding_ready && let Some(last) = feeds.last() {
        let next_ts = if last.ts >= lo {
            step_feed(last.ts)
        } else if lo - last.ts <= 12 * HOUR {
            let mut cur = step_feed(last.ts);
            while cur < lo {
                cur = step_feed(cur);
            }
            cur
        } else {
            lo + 7 * HOUR
        };
        first_next_ts = Some(next_ts);
        predicted_next_window = Some(fmt_window(next_ts));
        let mut cur = next_ts;
        while cur < hi && predicted_remaining_windows.len() < 12 {
            if cur >= lo {
                predicted_remaining_windows.push(fmt_window(cur));
            }
            cur = step_feed(cur);
        }
    }

    let bottles: Vec<(i64, NaiveDate, f64)> = feeds
        .iter()
        .filter_map(|f| Some((f.ts, f.day, f.bottle_ml?)))
        .collect();
    let today_logged_ml = bottles
        .iter()
        .filter(|b| b.1 == day)
        .map(|b| b.2)
        .sum::<f64>()
        .round() as i64;

    let (
        next_bottle_ml,
        single_bottle_range_ml,
        avg_completed_day_ml,
        predicted_today_total_ml,
        predicted_remaining_ml,
    ) = if bottles.is_empty() {
        (0_i64, [0_i64, 0_i64], 0_i64, 0_i64, 0_i64)
    } else {
        let target_daytime = first_next_ts
            .map(|ts| is_daytime_hour(local_hour(ts, zone)))
            .unwrap_or(true);
        let bucket_items: Vec<(f64, f64)> = bottles
            .iter()
            .filter(|&&(ts, _, _)| is_daytime_hour(local_hour(ts, zone)) == target_daytime)
            .map(|&(_, d, ml)| (ml, recency_weight(d, day)))
            .collect();
        let all_bottle_items: Vec<(f64, f64)> = bottles
            .iter()
            .map(|&(_, d, ml)| (ml, recency_weight(d, day)))
            .collect();
        let mean_ml = if bucket_items.len() >= 3 {
            weighted_mean(&bucket_items).unwrap()
        } else {
            weighted_mean(&all_bottle_items).unwrap()
        };
        let next_ml = round_step(mean_ml, 5).max(10);

        let range = if bottles.len() >= 3 {
            let mut mls: Vec<f64> = bottles.iter().map(|b| b.2).collect();
            mls.sort_by(f64::total_cmp);
            let mut r_lo = round_step(percentile_sorted(&mls, 0.25), 5)
                .min(next_ml)
                .max(10);
            let mut r_hi = round_step(percentile_sorted(&mls, 0.75), 5).max(next_ml);
            if r_hi - r_lo < 10 {
                r_lo = (next_ml - 10).max(10);
                r_hi = next_ml + 10;
            }
            [r_lo, r_hi]
        } else {
            [
                round_step((next_ml as f64 - 15.0).max(10.0), 5),
                round_step(next_ml as f64 + 15.0, 5),
            ]
        };

        let mut per_day = std::collections::BTreeMap::<NaiveDate, (usize, f64)>::new();
        for &(_, d, ml) in &bottles {
            if d < day {
                let entry = per_day.entry(d).or_insert((0, 0.0));
                entry.0 += 1;
                entry.1 += ml;
            }
        }
        let completed_multi: Vec<(f64, f64)> = per_day
            .iter()
            .filter(|(_, (c, _))| *c >= 2)
            .map(|(&d, &(_, total))| (total, recency_weight(d, day)))
            .collect();
        let completed_any: Vec<(f64, f64)> = per_day
            .iter()
            .map(|(&d, &(_, total))| (total, recency_weight(d, day)))
            .collect();
        let avg_day_ml = weighted_mean(if !completed_multi.is_empty() {
            &completed_multi
        } else {
            &completed_any
        })
        .map(|v| v.round() as i64)
        .unwrap_or(0);

        let est_remaining_slots = if feeding_ready {
            predicted_remaining_windows.len() as f64
        } else {
            let mut slots = 0_usize;
            let mut cur = feeds
                .last()
                .map(|f| step_feed(f.ts.max(lo)))
                .unwrap_or(lo + 7 * HOUR);
            while cur < hi && slots < 10 {
                if cur >= lo {
                    slots += 1;
                }
                cur = step_feed(cur);
            }
            slots as f64
        };

        let recent_feeds: Vec<&FeedSample> = feeds
            .iter()
            .filter(|f| (day - f.day).num_days() <= 6)
            .collect();
        let share_pool = if recent_feeds.is_empty() {
            feeds.iter().collect::<Vec<_>>()
        } else {
            recent_feeds
        };
        let bottle_share = share_pool.iter().filter(|f| f.bottle_ml.is_some()).count() as f64
            / share_pool.len().max(1) as f64;

        let schedule_proj =
            today_logged_ml as f64 + est_remaining_slots * bottle_share * next_ml as f64;
        let today_feed_count = feeds.iter().filter(|f| f.day == day).count();
        let blended = if avg_day_ml > 0 && today_feed_count > 0 {
            0.65 * schedule_proj + 0.35 * avg_day_ml as f64
        } else if avg_day_ml > 0 {
            0.40 * schedule_proj + 0.60 * avg_day_ml as f64
        } else {
            schedule_proj
        };
        let min_ceil10 = if today_logged_ml > 0 {
            ((today_logged_ml + 9) / 10) * 10
        } else {
            0
        };
        let total_ml = round_step(blended, 10).max(min_ceil10);
        let rem_ml = (total_ml - today_logged_ml).max(0);
        (next_ml, range, avg_day_ml, total_ml, rem_ml)
    };

    let poop_count = poops.len();
    let poop_ready = poop_count >= 2;
    let today_poop_count = poops.iter().filter(|p| p.day == day).count();
    let start_day = [earliest_care_day, poops.first().map(|p| p.day)]
        .into_iter()
        .flatten()
        .min()
        .unwrap_or(day);
    let span_days = ((day - start_day).num_days() + 1).clamp(1, 14) as f64;
    let avg_per_day = if poop_count == 0 {
        0.0
    } else {
        ((poop_count as f64 / span_days) * 10.0).round() / 10.0
    };
    let typical_interval_hours = if poop_ready {
        let mut hrs: Vec<f64> = poops
            .windows(2)
            .map(|w| (w[1].ts - w[0].ts) as f64 / 3_600_000.0)
            .filter(|&h| h >= 0.25)
            .collect();
        if hrs.is_empty() {
            hrs = poops
                .windows(2)
                .map(|w| (w[1].ts - w[0].ts) as f64 / 3_600_000.0)
                .filter(|&h| h > 0.0)
                .collect();
        }
        if hrs.is_empty() {
            None
        } else {
            hrs.sort_by(f64::total_cmp);
            let slice = if hrs.len() >= 4 {
                &hrs[1..hrs.len() - 1]
            } else {
                &hrs[..]
            };
            let mean = slice.iter().sum::<f64>() / slice.len() as f64;
            Some((mean * 10.0).round() / 10.0)
        }
    } else {
        None
    };

    let pattern = if !poop_ready {
        "insufficient"
    } else if avg_per_day >= 1.8 {
        "daily_multi"
    } else if avg_per_day >= 0.75 && typical_interval_hours.is_none_or(|h| h <= 32.0) {
        "daily_regular"
    } else {
        "multi_day"
    };
    let (exp_lo, exp_hi) = match pattern {
        "daily_multi" => {
            let lo_c = (avg_per_day.floor() as i64).max(2);
            let hi_c = (avg_per_day.ceil() as i64 + 1).max(lo_c + 1);
            (lo_c, hi_c)
        }
        "daily_regular" => (1, 2),
        "multi_day" => (0, 1),
        _ => (0, 2),
    };
    let expected_today_range = [exp_lo, exp_hi.max(today_poop_count as i64)];

    let mut peak_windows = Vec::new();
    if poop_ready {
        let mut bins = [0.0_f64; 24];
        for p in &poops {
            let h = local_hour(p.ts, zone) as usize % 24;
            bins[h] += recency_weight(p.day, day);
        }
        let mut smoothed = [0.0_f64; 24];
        for h in 0..24 {
            smoothed[h] = 0.25 * bins[(h + 23) % 24] + 0.50 * bins[h] + 0.25 * bins[(h + 1) % 24];
        }
        let mut candidates: Vec<(usize, f64)> = (0..24)
            .filter(|&h| bins[h] + bins[(h + 1) % 24] > 0.0)
            .map(|h| (h, smoothed[h] + smoothed[(h + 1) % 24] + 0.05 * bins[h]))
            .collect();
        candidates.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        let best = candidates.first().map(|c| c.1).unwrap_or(0.0);
        let mut chosen_hours: Vec<usize> = Vec::new();
        for (h, score) in candidates {
            if chosen_hours.len() >= 3 || score < best * 0.2 {
                break;
            }
            if !chosen_hours.iter().any(|&ch| {
                let diff = h.abs_diff(ch);
                diff.min(24 - diff) < 2
            }) {
                chosen_hours.push(h);
            }
        }
        chosen_hours.sort_unstable();
        for h in chosen_hours {
            if h == 22 {
                peak_windows.push("22:00–24:00".to_string());
            } else {
                peak_windows.push(format!("{h:02}:00–{:02}:00", (h + 2) % 24));
            }
        }
    }

    let post_feed_within_45m_percent = if poops.is_empty() {
        0_i64
    } else {
        let matched = poops
            .iter()
            .filter(|p| {
                feeds.iter().any(|f| {
                    p.ts >= f.ts && (p.ts - f.ts <= 45 * 60_000 || p.ts - f.end_ts <= 45 * 60_000)
                })
            })
            .count();
        ((matched as f64 / poops.len() as f64) * 100.0).round() as i64
    };

    json!({
        "feeding": {
            "ready": feeding_ready,
            "sampleCount": feed_count,
            "typicalIntervalMinutes": typical_interval_min,
            "dayIntervalMinutes": day_interval_min,
            "nightIntervalMinutes": night_interval_min,
            "lastFeedTime": last_feed_time,
            "predictedNextWindow": predicted_next_window,
            "predictedRemainingWindows": predicted_remaining_windows,
            "volume": {
                "nextBottleMl": next_bottle_ml,
                "singleBottleRangeMl": single_bottle_range_ml,
                "todayLoggedMl": today_logged_ml,
                "avgCompletedDayMl": avg_completed_day_ml,
                "predictedTodayTotalMl": predicted_today_total_ml,
                "predictedRemainingMl": predicted_remaining_ml
            }
        },
        "poop": {
            "ready": poop_ready,
            "sampleCount": poop_count,
            "pattern": pattern,
            "avgPerDay": avg_per_day,
            "typicalIntervalHours": typical_interval_hours,
            "todayLoggedCount": today_poop_count,
            "expectedTodayRange": expected_today_range,
            "peakWindows": peak_windows,
            "postFeedWithin45mPercent": post_feed_within_45m_percent
        },
        "note": "基于近期喂养与排便记录统计推算，仅供日常照护安排参考，非医疗诊断；请结合宝宝饥饿与饱足信号优先按需喂养。"
    })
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
    if let Some(p) = ctx.get("pregnancy") {
        let (_, day) = journal_date(ctx)?;
        let due = p["due"]
            .as_str()
            .and_then(date)
            .ok_or_else(|| Error::bad("Missing due date"))?;
        let remaining = (due - day).num_days();
        let gestation = (280 - remaining).max(0);
        return Ok(
            json!({"day":day.to_string(), "target":"pregnancy", "weeks":gestation/7,
            "days":gestation%7, "remaining":remaining.max(0), "measurements":ctx["measurements"],
            "tasks":ctx["tasks"]}),
        );
    }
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
    let mut pumped_minutes = 0.;
    let mut pumped_count = 0;
    let mut sleep = 0;
    let mut pee = 0;
    let mut poop = 0;
    let mut growths = Vec::new();
    let mut moments = Vec::new();
    let mut alerts = Vec::new();
    let mut symptoms = Vec::new();
    let mut forecast_feeds = Vec::new();
    let mut forecast_poops = Vec::new();
    let mut earliest_care_day: Option<NaiveDate> = None;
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
                    pumped_minutes += num(r, &["minutes"])
                        .or_else(|| Some(num(r, &["duration"])? / 60000.))
                        .unwrap_or(0.)
                        .max(0.);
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
        if (day - d).num_days() < 14 {
            earliest_care_day = Some(earliest_care_day.map_or(d, |prev| prev.min(d)));
            match kind {
                "bottle" => {
                    if let Some(ml) = num(r, &["ml", "volumeMl"]).filter(|&v| v > 0.0) {
                        forecast_feeds.push(FeedSample {
                            ts,
                            end_ts: ts,
                            day: d,
                            bottle_ml: Some(ml),
                        });
                    }
                }
                "breast" if r["way"] != "吸奶器" => {
                    let dur_ms = num(r, &["minutes"])
                        .map(|m| (m.max(0.0) * 60_000.0) as i64)
                        .or_else(|| r["duration"].as_i64().map(|ms| ms.max(0)))
                        .unwrap_or(0)
                        .min(45 * 60_000);
                    forecast_feeds.push(FeedSample {
                        ts,
                        end_ts: ts + dur_ms,
                        day: d,
                        bottle_ml: None,
                    });
                }
                "poop" => {
                    forecast_poops.push(PoopSample { ts, day: d });
                }
                _ => {}
            }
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
        let stool = format!("{color} {}", r["texture"]);
        let alert = if r["resolved"] == true || r["active"] == false {
            None
        } else if kind == "health"
            && num(r, &["temp", "temperatureC"]).is_some_and(|n| n >= 38.)
            && birth.is_some_and(|b| {
                d >= b
                    && b.checked_add_months(Months::new(3))
                        .is_some_and(|end| d < end)
            })
        {
            Some((
                "young_infant_fever",
                "urgent",
                "未满三个月且体温达到 38°C，请立即联系儿科接受紧急评估。",
            ))
        } else if kind == "poop"
            && ["灰白", "陶土", "acholic", "clay", "chalk", "white stool"]
                .iter()
                .any(|s| stool.contains(s))
        {
            Some((
                "acholic_stool",
                "urgent",
                "灰白或陶土色便，请尽快联系儿科。",
            ))
        } else if kind == "poop"
            && ["果冻", "currant jelly", "currant-jelly"]
                .iter()
                .any(|s| stool.contains(s))
        {
            Some((
                "currant_jelly_stool",
                "emergency",
                "暗红果冻样大便，请立即急诊就医。",
            ))
        } else if kind == "poop" && stool.contains('血') {
            Some((
                "blood_stool",
                "urgent",
                "大便出现血丝或粘液血丝，请尽快联系儿科评估。",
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
    let forecast = compute_forecast(
        zone,
        day,
        lo,
        birth,
        earliest_care_day,
        forecast_feeds,
        forecast_poops,
    );
    Ok(
        json!({"day":day,"utcOffsetMinutes":offset,"profile":profile_digest(p),"daily":{"bottleMl":bottle,"feedingCount":feeds,"breastMinutes":breast,"pumpedMl":pumped_ml,"pumpedMinutes":pumped_minutes,"pumpedCount":pumped_count,"sleepMinutes":sleep as f64/60000.,"pee":pee,"poop":poop},
        "forecast":forecast,"growth":growths,"recentMoments":recent_moments,"alerts":alerts,"maternalIntake":{"protein":protein,"iron":iron,"calcium":calcium,"fiber":fiber,"units":{"protein":"g","iron":"mg","calcium":"mg","fiber":"g"},"unknownFoods":unknown},"correlations":correlations,"correlationWindowHours":48}),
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

pub const INVENTORY_UNITS: &[&str] = &[
    "g", "ml", "片", "包", "袋", "盒", "支", "粒", "瓶", "个", "件", "套", "条", "双", "辆", "台",
    "本", "卷", "罐", "抽", "次",
];

pub static CONSUMABLE_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(
        r"(?i)奶粉|配方奶|配方粉|水解|氨基酸|纸尿裤|拉拉裤|尿不湿|成长裤|学步裤|纸尿片|安心裤|游泳裤|储奶袋|存奶袋|母乳保鲜袋|防溢乳垫|溢乳垫|一次性|产褥垫|护理垫|隔尿巾|刀纸|卫生巾|恶露垫|安睡裤|冷敷垫|冷敷贴|棉柔巾|云柔巾|湿巾|湿纸巾|抽纸|卷纸|卫生纸|厨房纸|垃圾袋|保鲜袋|保鲜膜|洗衣液|洗衣皂|洗衣粉|内衣皂|凝珠|清洗剂|清洁剂|洗洁精|清洁慕斯|果蔬净|果蔬洗|奶瓶洗|去渍|除菌液|消毒液|柔顺剂|润肤|面霜|保湿霜|保湿乳|身体乳|护臀|红屁屁|紫草膏|青草膏|炉甘石|氧化锌|止痒|羊脂膏|乳头霜|乳头膏|皲裂膏|妊娠纹|抚触|按摩油|山茶油|橄榄油|沐浴(?:露|乳|液|泡泡|慕斯|啫喱|皂)|洗发(?:露|水|乳|液|泡泡|慕斯|皂)|洗手液|爽身|松花粉|牙膏|漱口水|口腔清洁|月子牙刷|纱布牙刷|驱蚊液|驱蚊水|驱蚊贴|花露水|防晒|唇膏|维生素|\bd3\b|\bad\b|益生菌|乳糖酶|\bdha\b|钙铁锌|钙镁锌|海藻油|鱼肝油|乳铁蛋白|铁剂|滴剂|鼻喷|生理盐水|退热贴|棉签|棉球|纱布块|酒精棉|酒精片|碘伏|消毒棉|肚脐贴|护脐贴|创可贴",
    )
    .unwrap()
});

pub static DURABLE_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(
        r"(?i)耳温枪|体温计|额温枪|水温计|温湿度计|湿度计|吸鼻器|洗鼻器|雾化器|胎心仪|血氧仪|血压计|喂药器|私处冲洗器|冲洗器|指甲剪|指甲钳|磨甲器|理发器|推剪|摄像机|摄像头|看护器|监护器|监护仪|监控|婴儿监护|小夜灯|拍拍灯|伴睡灯|喂奶灯|床头灯|白噪音|空气净化|净化器|加湿器|除湿机|除螨仪|吸尘器|洗衣机|干衣机|驱蚊器|灭蚊灯|风扇|暖风机|奶瓶|储奶瓶|奶嘴|乳头保护罩|乳盾|吸奶器|集奶器|消毒|烘干|温奶|暖奶|调奶|冲奶机|泡奶机|恒温壶|恒温水壶|养生壶|烧水壶|电水壶|电热水壶|饮水机|辅食机|破壁机|料理棒|电炖|辅食锅|汤锅|奶锅|蒸锅|炖盅|辅食碗|辅食勺|感温勺|餐盘|叉勺|学饮杯|吸管杯|鸭嘴杯|敞口杯|保温杯|月子水杯|奶瓶刷|奶嘴刷|奶刷|杯刷|咬咬乐|辅食剪|研磨碗|辅食盒|奶粉盒|澡盆|浴盆|洗澡盆|浴桶|游泳桶|浴架|浴垫|浴网|浴床|洗屁屁|脸盆|浴巾|方巾|洗脸巾|毛巾|干发帽|洗头帽|挡水帽|衣架|晾衣架|晒衣|收纳|整理箱|尿布台|抚触台|尿布桶|脏衣篓|脏衣篮|防撞|安全锁|马桶|坐便器|脚踏凳|推车|婴儿车|伞车|溜娃|遛娃|安全座椅|提篮|背带|腰凳|背巾|妈咪包|母婴包|餐椅|成长椅|哄睡椅|秋千椅|摇篮|围栏|防护栏|安全门栏|折叠床|便携床|床中床|电动摇椅|摇椅|电动摇篮|遮阳棚|防风罩|防雨罩|雨罩|和尚服|蝴蝶衣|连体衣|哈衣|爬服|包屁衣|半背衣|婴儿服|内衣|秋衣|家居服|月子服|哺乳衣|哺乳文胸|哺乳内衣|孕妇装|束缚带|收腹带|骨盆带|托腹带|月子鞋|月子帽|睡袋|包单|抱被|包被|襁褓|口水巾|围嘴|围兜|拍嗝巾|汗巾|肚围|罩衣|反穿衣|枕|斜坡垫|哺乳枕|袜|学步鞋|婴儿鞋|胎帽|帽子|手套|护膝|隔尿垫|婴儿床|拼接床|床垫|床笠|床单|被套|被芯|床围|蚊帐|凉席|毛毯|盖毯|豆豆毯|视觉.*卡|黑白卡|彩卡|追视卡|安抚|牙胶|磨牙|咬咬胶|摇铃|抓握球|曼哈顿球|脚踏钢琴|健身架|早教机|故事机|布书|绘本|早教书|爬行垫|爬爬垫|床铃|积木|玩具",
    )
    .unwrap()
});

static APPLIANCE_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(
        r"(?i)摄像机|摄像头|看护器|监护器|监护仪|监控|婴儿监护|空气净化|净化器|加湿器|除湿机|除螨仪|吸尘器|洗衣机|干衣机|消毒|烘干|温奶|暖奶|调奶|冲奶机|泡奶机|恒温壶|恒温水壶|养生壶|烧水壶|电水壶|电热水壶|饮水机|辅食机|破壁机|电动吸奶器|吸奶器|安全座椅|餐椅|成长椅|电动摇椅|摇椅|电动摇篮|脚踏钢琴|健身架|早教机|故事机",
    )
    .unwrap()
});

static LIQUID_CLEANER_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(r"洗衣液|清洗剂|清洁剂|洗洁精|果蔬净|果蔬洗|奶瓶洗|除菌液|消毒液|柔顺剂")
        .unwrap()
});

static MATERNAL_EXCLUDE_DIAPER_RE: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"产妇|孕产|月子|经期|卫生巾").unwrap());
static CAT_DIAPER_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(r"纸尿裤|拉拉裤|尿不湿|成长裤|学步裤|安心裤|纸尿片|游泳裤").unwrap()
});
static CAT_BATH_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(
        r"摄像机|摄像头|看护器|监护器|监护仪|监控|婴儿监护|温湿度计|湿度计|小夜灯|拍拍灯|伴睡灯|喂奶灯|床头灯|白噪音|空气净化|净化器|加湿器|除湿机|除螨仪|吸尘器|洗衣机|干衣机|驱蚊器|电蚊香|灭蚊灯|推车风扇|婴儿风扇|暖风机|澡盆|浴盆|洗澡盆|浴桶|游泳桶|浴架|浴垫|浴网|浴床|水温计|洗屁屁|洗臀盆|脸盆|浴巾|纱布方巾|小方巾|童巾|毛巾|干发帽|洗头帽|挡水帽|(?:洗衣|衣领|内衣)(?:液|皂|粉|凝珠)|除菌液|消毒液|柔顺剂|(?:奶瓶|果蔬|玩具).*(?:清洗|清洁|洗洁精|泡腾)|清洗剂|清洁剂|洗洁精|果蔬净|去渍|指甲剪|指甲钳|磨甲器|理发器|婴儿衣架|儿童衣架|晾衣架|收纳推车|收纳箱|整理箱|收纳柜|收纳架|收纳袋|尿布台|抚触台|尿布桶|脏衣篓|脏衣篮|垃圾袋|防撞条|防撞角|安全锁|抽纸|卷纸|卫生纸|厨房纸|坐便器|儿童马桶",
    )
    .unwrap()
});
static CAT_TOY_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(
        r"安抚奶嘴|安抚巾|安抚玩偶|牙胶|磨牙棒|咬咬胶|视觉.*卡|黑白卡|彩卡|追视卡|手摇铃|摇铃|抓握球|曼哈顿球|健身架|脚踏钢琴|布书|绘本|早教书|早教机|故事机|火火兔|爬行垫|爬爬垫|床铃|积木",
    )
    .unwrap()
});
static CAT_GEAR_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(
        r"婴儿车|推车|伞车|溜娃神器|遛娃神器|溜娃车|安全座椅|安全提篮|汽车座椅|婴儿提篮|背带|腰凳|背巾|妈咪包|母婴包|餐椅|成长椅|哄睡椅|摇篮椅|秋千椅|游戏围栏|防护栏|安全门栏|折叠床|便携床|床中床|电动摇椅|摇椅|电动摇篮|遮阳棚|防风罩|防雨罩|雨罩",
    )
    .unwrap()
});
static CAT_CLOTH_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(
        r"和尚服|蝴蝶衣|连体衣|哈衣|爬服|包屁衣|半背衣|婴儿服|内衣套|秋衣|家居服|月子服|哺乳衣|哺乳文胸|哺乳内衣|孕妇装|月子鞋|月子帽|月子袜|产妇帽|束缚带|收腹带|骨盆带|托腹带|分腿睡袋|恒温睡袋|防惊跳睡袋|睡袋|包单|抱被|包被|襁褓|口水巾|围嘴|围兜|拍嗝巾|汗巾|肚围|罩衣|反穿衣|云片枕|定型枕|婴儿枕|哺乳枕|授乳枕|孕妇枕|斜坡垫|婴儿袜|地板袜|学步袜|袜子|学步鞋|婴儿鞋|步前鞋|胎帽|婴儿帽|护囟门帽|防抓手套|婴儿手套|护膝|隔尿垫|婴儿床|拼接床|床垫|床笠|床单|被套|被芯|床围|蚊帐|凉席|婴儿毛毯|盖毯|豆豆毯",
    )
    .unwrap()
});
static CAT_FEED_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(
        r"奶瓶|储奶瓶|奶嘴|吸奶器|集奶器|防溢乳垫|溢乳垫|乳头保护罩|乳盾|温奶|暖奶|调奶|冲奶机|泡奶机|恒温壶|恒温水壶|养生壶|烧水壶|电水壶|电热水壶|消毒柜|消毒锅|消毒器|消毒烘干|消毒|烘干|储奶|存奶袋|母乳保鲜袋|辅食机|破壁机|料理棒|电炖|辅食锅|汤锅|奶锅|蒸锅|炖盅|辅食碗|辅食勺|感温勺|餐盘|叉勺|学饮杯|吸管杯|鸭嘴杯|敞口杯|保温杯|月子水杯|奶瓶刷|奶嘴刷|奶刷|杯刷|咬咬乐|辅食剪|研磨碗|辅食盒|奶粉盒",
    )
    .unwrap()
});
static CAT_FORMULA_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(r"奶粉|配方奶|配方粉|适度水解|深度水解|氨基酸配方|[一二三四1-4]段").unwrap()
});
static CAT_CARE_RE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(
        r"(?i)润肤|面霜|乳头霜|乳头膏|羊脂膏|皲裂膏|妊娠纹|山茶油|橄榄油|护臀|红屁屁|紫草膏|青草膏|炉甘石|氧化锌|止痒|驱蚊液|驱蚊水|驱蚊贴|花露水|霜|乳|产褥垫|护理垫|刀纸|卫生巾|恶露垫|安睡裤|安心裤|一次性内裤|一次性隔尿垫|冷敷垫|冷敷贴|冲洗器|月子牙刷|纱布牙刷|指套牙刷|牙膏|洗手液|湿巾|湿纸巾|棉柔巾|云柔巾|洗脸巾|棉签|棉棒|棉球|碘伏|酒精棉|酒精片|创可贴|肚脐贴|护脐贴|洗发|沐浴|抚触|按摩油|爽身|松花粉|退热贴|耳温枪|体温计|额温枪|吸鼻器|洗鼻器|雾化器|胎心仪|喂药器|鼻喷|生理盐水|维生素|\bd3\b|\bad\b|益生菌|乳糖酶|\bdha\b|钙铁锌|钙镁锌|海藻油|鱼肝油|乳铁蛋白|铁剂",
    )
    .unwrap()
});

pub fn classify_inventory_category(name: &str) -> Option<&'static str> {
    if !MATERNAL_EXCLUDE_DIAPER_RE.is_match(name) && CAT_DIAPER_RE.is_match(name) {
        Some("纸尿裤")
    } else if CAT_BATH_RE.is_match(name) {
        Some("洗浴日用")
    } else if CAT_TOY_RE.is_match(name) {
        Some("玩具早教")
    } else if CAT_GEAR_RE.is_match(name) {
        Some("出行大件")
    } else if !name.contains("一次性") && CAT_CLOTH_RE.is_match(name) {
        Some("衣物床品")
    } else if CAT_FEED_RE.is_match(name) {
        Some("喂养器具")
    } else if CAT_FORMULA_RE.is_match(name) {
        Some("奶粉")
    } else if CAT_CARE_RE.is_match(name) {
        Some("洗护医药")
    } else {
        None
    }
}

pub fn is_inventory_consumable(
    cat: &str,
    brand: &str,
    name: &str,
    unit: Option<&str>,
    min_stock: Option<f64>,
    explicit: Option<bool>,
) -> bool {
    if min_stock.is_some_and(|n| n > 0.0) {
        return true;
    }
    if matches!(cat, "奶粉" | "纸尿裤") {
        return true;
    }
    if let Some(flag) = explicit {
        return flag;
    }
    let text = format!("{name} {brand}");
    if text.contains("洗脸巾")
        && unit.is_some_and(|u| matches!(u, "包" | "袋" | "盒" | "片" | "卷" | "抽"))
    {
        return true;
    }
    if CONSUMABLE_RE.is_match(&text) {
        return true;
    }
    if DURABLE_RE.is_match(&text) {
        return false;
    }
    matches!(cat, "奶粉" | "纸尿裤" | "洗护医药")
}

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

fn default_inventory_unit_for(
    cat: &str,
    brand: &str,
    name: &str,
    consumable: bool,
) -> &'static str {
    match cat {
        "奶粉" => "g",
        "纸尿裤" => "片",
        _ => {
            let text = format!("{name} {brand}");
            if !consumable && APPLIANCE_RE.is_match(&text) {
                "台"
            } else if cat == "洗护医药" && !consumable {
                "个"
            } else if cat == "洗浴日用" && consumable && LIQUID_CLEANER_RE.is_match(&text) {
                "ml"
            } else {
                default_inventory_unit(cat)
            }
        }
    }
}

fn default_inventory_size_for(
    cat: &str,
    brand: &str,
    name: &str,
    unit: &str,
    consumable: bool,
) -> f64 {
    match cat {
        "奶粉" => 800.0,
        "纸尿裤" => 68.0,
        "洗护医药" if consumable => 300.0,
        "洗浴日用"
            if consumable
                && unit == "ml"
                && LIQUID_CLEANER_RE.is_match(&format!("{name} {brand}")) =>
        {
            500.0
        }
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
        "bottle" => &["ml", "milk", "side", "flags", "itemId"],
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
        "bottle" => {
            range("ml", 10., 240.)
                && e.get("side").is_none_or(|v| {
                    e["milk"] == "瓶喂母乳" && matches!(v.as_str(), Some("左侧" | "右侧"))
                })
        }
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
            let brand_str = e["brand"].as_str().unwrap_or("").trim();
            let name_str = e["name"].as_str().unwrap_or("").trim();
            let consumable = is_inventory_consumable(
                cat,
                brand_str,
                name_str,
                e["unit"].as_str().map(str::trim),
                e["minStock"].as_f64(),
                e["consumable"].as_bool(),
            );
            let eff_unit = e["unit"].as_str().map(str::trim).unwrap_or_else(|| {
                default_inventory_unit_for(cat, brand_str, name_str, consumable)
            });
            let eff_size = e.get("size").and_then(Value::as_f64).unwrap_or_else(|| {
                default_inventory_size_for(cat, brand_str, name_str, eff_unit, consumable)
            });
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
        let brand = e["brand"].as_str().unwrap_or("").trim();
        let name = e["name"].as_str().unwrap().trim();
        let consumable = is_inventory_consumable(
            cat,
            brand,
            name,
            e["unit"].as_str().map(str::trim),
            e["minStock"].as_f64(),
            e["consumable"].as_bool(),
        );
        let unit = e["unit"]
            .as_str()
            .map(str::trim)
            .unwrap_or_else(|| default_inventory_unit_for(cat, brand, name, consumable));
        let size = e["size"]
            .as_f64()
            .unwrap_or_else(|| default_inventory_size_for(cat, brand, name, unit, consumable));
        fields["brand"] = json!(brand);
        fields["name"] = json!(name);
        fields["unit"] = json!(unit);
        fields["size"] = json!(size);
        fields["consumable"] = json!(consumable);
        if fields.get("clothSize").is_none()
            && let Some(cs) = e["clothingSize"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
        {
            fields["clothSize"] = json!(cs);
        }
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
    fn mucus_blood_texture_alert_and_builtin_skill_metadata() {
        for texture in [json!("粘液血丝"), json!(["稀", "粘液血丝"])] {
            let c = json!({"day":"2026-06-14","baby":{"birth":"2026-05-01"},"records":[{"type":"poop","day":"2026-06-14","color":"黄色","texture":texture}]});
            let a = analyze(&c).unwrap();
            assert_eq!(a["alerts"][0]["code"], "blood_stool");
            assert_eq!(a["alerts"][0]["urgency"], "urgent");
        }
        for &(name, content) in crate::skills::BUILTINS {
            assert!(content.len() < 8 * 1024);
            crate::skills::metadata(name, content).unwrap();
        }
    }
    #[test]
    fn actual_family_export_selects_only_the_active_baby_and_preserves_partial_growth() {
        let export = json!({"active":"chosen","babies":[{"id":"other","name":"sibling","records":[{"type":"bottle","day":"2026-02-26","ml":200}]},baby()],
            "day":"2026-02-26","utcOffsetMinutes":0});
        let v = analyze(&export).unwrap();
        assert_eq!(v["profile"]["id"], "chosen");
        assert_eq!(
            v["daily"],
            json!({"bottleMl":70.0,"feedingCount":2,"breastMinutes":10.0,"pumpedMl":180.0,"pumpedMinutes":15.0,"pumpedCount":2,"sleepMinutes":40.0,"pee":1,"poop":2})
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
            ("bottle", json!({"milk":"瓶喂母乳","ml":120,"side":"左侧"})),
            ("bottle", json!({"milk":"瓶喂母乳","ml":120,"side":"右侧"})),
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
            ("bottle", json!({"milk":"瓶喂母乳","ml":120,"side":"双侧"})),
            ("bottle", json!({"milk":"配方奶","ml":120,"side":"左侧"})),
            ("bottle", json!({"ml":120,"side":"左侧"})),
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

    #[test]
    fn smart_nursery_cookware_and_postpartum_inventory_classification_and_consumable_parity() {
        for (name, expected_cat, expected_consumable) in [
            ("智能摄像机母婴看护版", Some("洗浴日用"), false),
            ("奶瓶消毒烘干一体机 8035", Some("喂养器具"), false),
            ("304不锈钢汤锅 24cm", Some("喂养器具"), false),
            ("可折叠数显婴儿洗澡盆+浴架", Some("洗浴日用"), false),
            ("便携多功能奶瓶奶嘴刷套装 EA08", Some("喂养器具"), false),
            ("婴儿奶瓶果蔬清洗剂 700ml", Some("洗浴日用"), true),
            ("防胀气宽口径玻璃奶瓶 160ml", Some("喂养器具"), false),
            ("金领冠珍护铂萃1段婴儿配方奶粉", Some("奶粉"), true),
            ("全玻璃恒温养生壶/母婴调奶器 1.5L", Some("喂养器具"), false),
            ("婴儿抚触山茶油", Some("洗护医药"), true),
            ("婴儿山茶油夏季面霜", Some("洗护医药"), true),
            ("一次性防溢乳垫", Some("喂养器具"), true),
            ("产妇安心裤", Some("洗护医药"), true),
            ("一次性内裤", Some("洗护医药"), true),
            ("纯棉哺乳内衣", Some("衣物床品"), false),
            ("耳温枪体温计", Some("洗护医药"), false),
        ] {
            assert_eq!(
                classify_inventory_category(name),
                expected_cat,
                "category mismatch for {name}"
            );
            let cat = expected_cat.unwrap();
            assert_eq!(
                is_inventory_consumable(cat, "", name, None, None, None),
                expected_consumable,
                "consumable mismatch for {name}"
            );
        }

        // Smart nursery camera defaults to durable 1 台, ear thermometer to durable 1 个 (never 300ml!)
        let cam = action(&json!({
            "type": "inventory",
            "fields": {"cat": "洗浴日用", "brand": "小米", "name": "智能摄像机母婴看护版"}
        }))
        .unwrap();
        assert_eq!(cam["fields"]["unit"], "台");
        assert_eq!(cam["fields"]["size"], 1.0);
        assert_eq!(cam["fields"]["consumable"], false);

        let therm = action(&json!({
            "type": "inventory",
            "fields": {"cat": "洗护医药", "brand": "博朗", "name": "耳温枪"}
        }))
        .unwrap();
        assert_eq!(therm["fields"]["unit"], "个");
        assert_eq!(therm["fields"]["size"], 1.0);
        assert_eq!(therm["fields"]["consumable"], false);

        let pot = action(&json!({
            "type": "inventory",
            "fields": {"cat": "喂养器具", "brand": "京东京造", "name": "304不锈钢汤锅 24cm"}
        }))
        .unwrap();
        assert_eq!(pot["fields"]["unit"], "个");
        assert_eq!(pot["fields"]["size"], 1.0);
        assert_eq!(pot["fields"]["consumable"], false);
    }

    #[test]
    fn forecast_handles_empty_profiles_breastfed_babies_multi_day_poop_and_midnight_peaks() {
        // 1. Empty / new baby profile (< 2 samples) -> ready=false, pattern="insufficient"
        let empty = analyze(&json!({
            "day": "2026-06-14",
            "utcOffsetMinutes": 480,
            "baby": {"id": "b1", "birth": "2026-05-25"},
            "records": []
        }))
        .unwrap();
        assert_eq!(empty["forecast"]["feeding"]["ready"], false);
        assert_eq!(empty["forecast"]["feeding"]["sampleCount"], 0);
        assert_eq!(empty["forecast"]["feeding"]["dayIntervalMinutes"], 150);
        assert_eq!(empty["forecast"]["feeding"]["nightIntervalMinutes"], 180);
        assert_eq!(empty["forecast"]["feeding"]["lastFeedTime"], Value::Null);
        assert_eq!(
            empty["forecast"]["feeding"]["predictedNextWindow"],
            Value::Null
        );
        assert_eq!(
            empty["forecast"]["feeding"]["predictedRemainingWindows"],
            json!([])
        );
        assert_eq!(empty["forecast"]["feeding"]["volume"]["nextBottleMl"], 0);
        assert_eq!(
            empty["forecast"]["feeding"]["volume"]["predictedTodayTotalMl"],
            0
        );
        assert_eq!(empty["forecast"]["poop"]["ready"], false);
        assert_eq!(empty["forecast"]["poop"]["pattern"], "insufficient");
        assert_eq!(empty["forecast"]["poop"]["peakWindows"], json!([]));

        // 2. Exclusively breastfed + multi-day ("攒肚") poop pattern + circular cross-midnight 23:00–01:00 peak
        let ebf = analyze(&json!({
            "day": "2026-06-14",
            "utcOffsetMinutes": 480,
            "baby": {"id": "b2", "birth": "2026-03-10"},
            "records": [
                {"type": "breast", "way": "亲喂", "side": "左侧", "minutes": 15, "day": "2026-06-09", "time": "09:00"},
                {"type": "poop", "color": "金黄色", "day": "2026-06-09", "time": "23:40"},
                {"type": "breast", "way": "亲喂", "side": "右侧", "minutes": 15, "day": "2026-06-13", "time": "23:50"},
                {"type": "poop", "color": "金黄色", "day": "2026-06-14", "time": "00:20"},
                {"type": "breast", "way": "亲喂", "side": "左侧", "minutes": 12, "day": "2026-06-14", "time": "08:00"},
                {"type": "breast", "way": "吸奶器", "side": "双侧", "pumpedMl": 120, "day": "2026-06-14", "time": "09:30"},
                {"type": "breast", "way": "亲喂", "side": "右侧", "minutes": 14, "day": "2026-06-14", "time": "11:30"}
            ]
        }))
        .unwrap();
        assert_eq!(ebf["forecast"]["feeding"]["ready"], true);
        assert_eq!(ebf["forecast"]["feeding"]["sampleCount"], 4);
        assert_eq!(ebf["forecast"]["feeding"]["lastFeedTime"], "11:30");
        assert_eq!(ebf["forecast"]["feeding"]["volume"]["nextBottleMl"], 0);
        assert_eq!(
            ebf["forecast"]["feeding"]["volume"]["predictedTodayTotalMl"],
            0
        );
        assert_eq!(ebf["forecast"]["poop"]["ready"], true);
        assert_eq!(ebf["forecast"]["poop"]["pattern"], "multi_day");
        assert_eq!(ebf["forecast"]["poop"]["expectedTodayRange"], json!([0, 1]));
        assert_eq!(
            ebf["forecast"]["poop"]["peakWindows"],
            json!(["23:00–01:00"])
        );
        assert_eq!(ebf["forecast"]["poop"]["postFeedWithin45mPercent"], 50);
    }
}

/// Pregnancy cards carry only typed fields. Images stay on the originating client.
pub fn pregnancy_action(args: &Value) -> Result<Value> {
    let kind = field(args, "type")?;
    let f = &args["fields"];
    let mut fields = json!({});
    for key in ["day", "followDay"] {
        if let Some(s) = f[key].as_str().filter(|s| !s.is_empty()) {
            NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(|_| Error::bad("Invalid date"))?;
            if key == "day" || kind == "report" {
                fields[key] = json!(s);
            }
        }
    }
    if let Some(s) = f["time"].as_str().filter(|s| !s.is_empty()) {
        chrono::NaiveTime::parse_from_str(s, "%H:%M").map_err(|_| Error::bad("Invalid time"))?;
        fields["time"] = json!(s);
    }
    let title = match kind {
        "weight" if f["unit"] == "kg" && f["value"].as_f64().is_some_and(|v| v > 0.) => {
            fields["value"] = f["value"].clone();
            fields["unit"] = json!("kg");
            "体重"
        }
        "pressure"
            if f["unit"] == "mmHg"
                && f["high"]
                    .as_u64()
                    .zip(f["low"].as_u64())
                    .is_some_and(|(h, l)| h > l && l > 0) =>
        {
            fields["high"] = f["high"].clone();
            fields["low"] = f["low"].clone();
            fields["unit"] = json!("mmHg");
            "血压"
        }
        "report" | "question" => {
            let text = field(f, "text")?.trim();
            if text.is_empty() || text.chars().count() > 2000 {
                return Err(Error::bad("Check text length"));
            }
            fields["text"] = json!(text);
            if kind == "report" {
                "产检单草稿"
            } else {
                "就诊问题"
            }
        }
        _ => {
            return Err(Error::bad(
                "Check measurement, units and pregnancy card type",
            ));
        }
    };
    Ok(json!({"type":kind,"title":title,"fields":fields,"requiresConfirmation":true}))
}

#[test]
fn pregnancy_cards_are_typed_and_never_accept_media_or_writes() {
    let card=pregnancy_action(&json!({"type":"pressure","fields":{"high":112,"low":72,"unit":"mmHg","photo":"ignored","audience":"all"}})).unwrap();
    assert_eq!(card["fields"], json!({"high":112,"low":72,"unit":"mmHg"}));
    assert!(pregnancy_action(&json!({"type":"weight","fields":{"value":12}})).is_err());
    assert!(
        pregnancy_action(
            &json!({"type":"report","fields":{"text":"原文","followDay":"2026-02-29"}})
        )
        .is_err()
    );
    assert!(pregnancy_action(&json!({"type":"birth","fields":{}})).is_err());
}
