import assert from "node:assert/strict";
import { test } from "node:test";
import { reminderGaps } from "../src/services/reminder.js";

test("早晨提醒：三项配置缺哪项就说哪项，空格当作没填", () => {
  assert.deepEqual(reminderGaps({}), ["WECHAT_APPID", "WECHAT_APPSECRET", "WECHAT_REMINDER_TEMPLATE_ID"]);
  assert.deepEqual(reminderGaps({ appid: "wx123", secret: "s", templateId: "t" }), []);
  assert.deepEqual(reminderGaps({ appid: "wx123", secret: "s" }), ["WECHAT_REMINDER_TEMPLATE_ID"]);
  assert.deepEqual(reminderGaps({ appid: "  ", secret: "s", templateId: "t" }), ["WECHAT_APPID"]);
  assert.deepEqual(reminderGaps({ appid: "wx123", secret: "", templateId: "" }), ["WECHAT_APPSECRET", "WECHAT_REMINDER_TEMPLATE_ID"]);
});
