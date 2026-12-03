// 场合搜索：按名称、说明、需要的单品和同义词找。输入一句话（“我要去海边玩”）也能找到最接近的几个。
import type { Scene } from "../types/api";

export const SCENE_GROUPS = [
  { key: "work", label: "工作面试" }, { key: "formal", label: "重要仪式" }, { key: "social", label: "约会聚会" },
  { key: "life", label: "日常出行" }, { key: "festival", label: "节日相聚" },
] as const;

// 同义词只写用户可能会搜的说法。新增场合时在这里补一行，没写也能靠名称和说明搜到。
const ALIASES: Record<string, string> = {
  interview_finance: "面试 求职 银行 券商 投行 四大 咨询 律所 会计 金融 正装 西装",
  interview_tech: "面试 求职 互联网 程序员 大厂 科技 IT 产品 运营 笔试",
  daily_commute: "上班 通勤 日常 办公室 工作日 公司",
  wedding_guest: "婚礼 喝喜酒 结婚 参加婚礼 伴娘 伴郎 宾客 喜宴",
  graduation_defense: "答辩 毕业答辩 论文 开题 毕设",
  first_date: "约会 初次约会 第一次见面 见网友 表白",
  friends_gathering: "聚会 朋友 聚餐 出去玩 唱歌 KTV 逛街 同学聚会",
  class_library: "上课 图书馆 自习 学校 上学 教室 大学 校园",
  travel_citywalk: "旅行 旅游 出游 city walk 逛城市 拍照 打卡 景点",
  spring_festival: "春节 过年 拜年 新年 走亲戚 年夜饭",
  business_meeting: "商务 开会 会议 谈判 洽谈 客户 签约",
  weekend_casual: "周末 休闲 随便 在家 宅 日常 放松",
  sports_fitness: "运动 健身 跑步 瑜伽 球 游泳 锻炼 练舞",
  family_dinner: "家庭聚餐 家宴 吃饭 亲戚 长辈 全家 聚餐",
  hiking_outdoor: "徒步 爬山 登山 户外 远足 郊游 野外",
  party_evening: "晚宴 派对 宴会 酒会 晚会 礼服 盛装",
  client_visit: "拜访 客户 见客户 上门 谈合作 商务拜访 出差",
  presentation_speech: "演讲 汇报 述职 答辩 上台 发言 路演 培训 讲课 分享 PPT 开会汇报",
  internship_first_day: "实习 入职 第一天 报到 新员工 上班第一天 新工作 试用期",
  online_meeting: "线上 视频会议 网课 腾讯会议 钉钉 zoom 直播 面试线上 远程",
  job_fair: "招聘会 宣讲会 双选会 校招 秋招 春招 投简历 求职",
  graduation_ceremony: "毕业典礼 学士服 拍毕业照 毕业照 毕业",
  funeral: "葬礼 吊唁 追思 告别式 悼念 丧礼 守灵 殡仪 扫墓",
  annual_party: "年会 公司聚餐 尾牙 团建 公司晚会 颁奖 表彰",
  blind_date: "相亲 见面 介绍 相看 第一次见 交友",
  anniversary_dinner: "纪念日 周年 西餐 烛光晚餐 浪漫 生日晚餐 吃大餐 高级餐厅",
  birthday_party: "生日 派对 过生日 生日会 庆生",
  meet_parents: "见家长 见父母 上门 登门 未来岳父母 女朋友家 男朋友家 订婚",
  bar_night: "酒吧 夜店 夜场 蹦迪 清吧 喝酒 夜生活 live house",
  concert_festival: "音乐节 演唱会 追星 livehouse 现场 草莓音乐节 看演出 荧光棒",
  exam_day: "考试 考研 高考 期末 四六级 考证 笔试 考场",
  errand_home: "买菜 超市 跑腿 取快递 遛弯 小区 出门办事 倒垃圾 随便出门",
  beach_vacation: "海边 沙滩 度假 海岛 三亚 泳装 游泳 夏威夷 海滨 防晒",
  ski_trip: "滑雪 雪地 雪场 北海道 冬季旅行 东北 看雪 泡温泉",
  camping: "露营 野餐 烧烤 野营 帐篷 篝火 房车",
  long_flight: "飞机 长途 飞行 坐飞机 高铁 长途旅行 红眼航班 出国 火车 通勤路上",
  museum_cafe: "看展 展览 美术馆 博物馆 咖啡馆 探店 书店 逛街 下午茶 文艺",
  rainy_day: "下雨 雨天 雨 台风 梅雨 潮湿 下雪天 路滑",
  christmas_newyear: "圣诞 跨年 元旦 平安夜 新年夜 倒数 圣诞节 新年",
  valentines: "情人节 七夕 520 告白 纪念 情侣 浪漫约会 约会",
};

/** 测试用：核对每个场合都写了同义词 */
export const SCENE_ALIAS_CODES = Object.keys(ALIASES);

const STOP = new Set(["我要", "想去", "要去", "去参", "参加", "怎么", "穿什", "什么", "今天", "明天", "一下", "应该", "需要", "出门", "出去", "的时", "时候"]);
const norm = (value: string) => value.trim().toLowerCase();

export function sceneKeywords(scene: Scene): string {
  return norm([scene.name, scene.description ?? "", (scene.requiredItems ?? []).join(" "), ALIASES[scene.code] ?? ""].join(" "));
}

function tokenScore(scene: Scene, hay: string, token: string): number {
  if (norm(scene.name).includes(token)) return 12;
  if (hay.includes(token)) return 8;
  if (token.length < 3) return 0;
  let hits = 0;
  for (let index = 0; index + 2 <= token.length; index++) {
    const pair = token.slice(index, index + 2);
    if (!STOP.has(pair) && hay.includes(pair)) hits += 1;
  }
  return Math.min(hits * 3, 9);
}

/** 没有关键词时原样返回；有关键词时按相关度从高到低，原来的顺序作为同分时的次序。 */
export function searchScenes(scenes: readonly Scene[], query: string): Scene[] {
  const tokens = norm(query).split(/[\s,，、。.!！?？]+/).filter(Boolean);
  if (!tokens.length) return [...scenes];
  return scenes
    .map((scene, order) => {
      const hay = sceneKeywords(scene);
      return { scene, order, score: tokens.reduce((sum, token) => sum + tokenScore(scene, hay, token), 0) };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((entry) => entry.scene);
}

/** 搜不到时给几个能直接点的备选 */
export const FALLBACK_SCENES = ["daily_commute", "weekend_casual", "first_date", "friends_gathering"];
