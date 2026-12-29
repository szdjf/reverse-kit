// ============================================================
// 编程术语翻译 - 配置模板
// ------------------------------------------------------------
// 使用方式（二选一）：
//   1. 复制本文件为 ai-translate.config.local.js，填入你的 API Key
//      （该文件名已被 .gitignore，不会误提交）
//   2. 不建文件，直接在软件「编程术语翻译」页的配置面板里填，保存即生效
//
// 默认接入智谱 GLM-4-Flash（免费档）：https://open.bigmodel.cn
// 任何 OpenAI 兼容接口均可，改 baseUrl 即可。
// ============================================================

export default {
  // true = 默认走 AI；false = 纯离线词典（界面可随时切换）
  enabled: true,

  // OpenAI 兼容接口地址（智谱示例）
  baseUrl: 'https://open.bigmodel.cn/api/paas/v4',

  // 你的 API Key（不要把真实 Key 提交到仓库）
  apiKey: '在这里填入你的 API Key',

  // 免费档够用；也可换 glm-4-air / glm-4-plus 等
  model: 'glm-4-flash',
  temperature: 0.1,

  // 词典校正：AI 照常调用，但常见词用离线词典修正 AI 的错译。
  // 关掉它 = 纯 AI 输出（router 可能被翻成「路由器」）。
  dictionaryGuard: true,

  // 逐词提示词：免费档只擅长单词直译，整段对照表会复读原文
  systemPrompt: '把编程英文术语译成中文，只输出中文译文，不要解释，不要重复英文。',
}
