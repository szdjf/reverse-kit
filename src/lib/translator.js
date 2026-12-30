// 编程术语翻译内核：离线词典 + 标识符拆词 + AI（词典优先 + 逐词生僻词）。
// 配置三层优先级：界面填写（localStorage） > 本地私有文件 ai-translate.config.local.js > 内置默认。
// 本地私有文件被 .gitignore，不进开源仓库；构建时经 vite define 注入 __AI_CONFIG__。
const DEFAULT_AI_CONFIG = {
  enabled: false,
  baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  apiKey: '', // 在界面里填，或复制 ai-translate.config.example.js 为 ai-translate.config.local.js 后填这里
  model: 'glm-4-flash',
  temperature: 0.1,
  dictionaryGuard: true,
  systemPrompt: '把编程英文术语译成中文，只输出中文译文，不要解释，不要重复英文。',
}

let aiConfig = { ...DEFAULT_AI_CONFIG }
// __AI_CONFIG__ 由 vite define 在构建时注入本地私有配置（克隆仓库无该文件则注入空对象，
// 即走内置默认）。Node 直跑测试时，预先设置 globalThis.__AI_CONFIG__ 即可模拟注入。
const injected = typeof __AI_CONFIG__ !== 'undefined'
  ? __AI_CONFIG__
  : (globalThis.__AI_CONFIG__ || null)
if (injected) aiConfig = { ...DEFAULT_AI_CONFIG, ...injected }

/* ---------- 运行时配置：界面填写，覆盖文件默认 ---------- */
const CONFIG_KEY = 'reversekit.aiTranslateConfig'

function readRuntime() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

// 每次调用都读本地，保证界面保存后立即生效
function getConfig() {
  return { ...aiConfig, ...(readRuntime() || {}) }
}

function saveConfig(patch) {
  const next = { ...readRuntime(), ...patch }
  try { localStorage.setItem(CONFIG_KEY, JSON.stringify(next)) } catch { /* 存储不可用则忽略 */ }
  return getConfig()
}

function resetConfig() {
  try { localStorage.removeItem(CONFIG_KEY) } catch { /* 忽略 */ }
  return getConfig()
}

function sourceLabel() {
  return readRuntime() ? '界面配置（本地保存）' : '文件配置（ai-translate.config.js）'
}

/* ---------- 整词/短语精确映射：最高优先级 ---------- */
// 这里放「语境敏感词」和「必须整体翻译的短语」，防止被拆词拆错。
const PHRASES = {
  collection: { zh: '集合', note: '容器/数据集，非「收藏品」' },
  challenge: { zh: '挑战', note: 'CTF 题目 / 挑战-响应认证，非「挑战赛」' },
  agentstate: { zh: '智能体状态' },
  add_messages: { zh: '追加消息', note: 'reducer：把新消息并入状态而非覆盖' },
  reducer: { zh: '归约器', note: '决定多条更新如何合并成一个值' },
  keep_num: { zh: '保留条数' },
  trim_history: { zh: '裁剪历史' },
  convert_to_openai_messages: { zh: '转 OpenAI 消息格式' },
  chat_completions_create: { zh: '对话补全创建', note: 'OpenAI 兼容接口' },
  tool_calls: { zh: '工具调用' },
  tool_call_id: { zh: '工具调用 ID' },
  search_knowledge: { zh: '知识检索' },
  save_memory: { zh: '保存记忆' },
  load_memory: { zh: '加载记忆' },
  call_tool: { zh: '调用工具' },
  inmemorysaver: { zh: '内存检查点存储器', note: '图状态存在内存，进程退出即丢失' },
  checkpointer: { zh: '检查点存储器' },
  thread_id: { zh: '线程 ID', note: '会话隔离标识' },
  llm_node: { zh: '大模型节点' },
  tool_node: { zh: '工具节点' },
  openai_tools: { zh: 'OpenAI 工具集' },
  error: { zh: '错误' },
  exception: { zh: '异常' },
  warning: { zh: '警告' },
  callback: { zh: '回调' },
  middleware: { zh: '中间件' },
  payload: { zh: '载荷' },
  iterator: { zh: '迭代器' },
  generator: { zh: '生成器' },
  coroutine: { zh: '协程' },
  thread: { zh: '线程' },
  process: { zh: '进程' },
  buffer: { zh: '缓冲区' },
  cache: { zh: '缓存' },
  queue: { zh: '队列' },
  stack: { zh: '栈' },
  heap: { zh: '堆' },
  pointer: { zh: '指针' },
  reference: { zh: '引用' },
  snapshot: { zh: '快照' },
  registry: { zh: '注册表' },
  factory: { zh: '工厂' },
  singleton: { zh: '单例' },
  proxy: { zh: '代理' },
  adapter: { zh: '适配器' },
  facade: { zh: '门面' },
  decorator: { zh: '装饰器' },
  annotation: { zh: '注解' },
  interface: { zh: '接口' },
  abstract: { zh: '抽象' },
  override: { zh: '重写' },
  overload: { zh: '重载' },
  generic: { zh: '泛型' },
  template: { zh: '模板' },
  trait: { zh: '特征' },
  closure: { zh: '闭包' },
  lambda: { zh: '匿名函数' },
  async: { zh: '异步' },
  await: { zh: '等待异步结果' },
  mutex: { zh: '互斥锁' },
  semaphore: { zh: '信号量' },
  atomic: { zh: '原子操作' },
  transaction: { zh: '事务' },
  rollback: { zh: '回滚' },
  commit: { zh: '提交' },
  schema: { zh: '模式/结构定义' },
  migration: { zh: '数据迁移' },
  query: { zh: '查询' },
  cursor: { zh: '游标' },
  index: { zh: '索引' },
  primary_key: { zh: '主键' },
  foreign_key: { zh: '外键' },
  timestamp: { zh: '时间戳' },
  datetime: { zh: '日期时间' },
  timezone: { zh: '时区' },
  encoding: { zh: '编码' },
  decode: { zh: '解码' },
  encode: { zh: '编码' },
  encrypt: { zh: '加密' },
  decrypt: { zh: '解密' },
  digest: { zh: '摘要' },
  signature: { zh: '签名' },
  verify: { zh: '验证' },
  checksum: { zh: '校验和' },
  salt: { zh: '盐值' },
  iv: { zh: '初始化向量' },
  public_key: { zh: '公钥' },
  private_key: { zh: '私钥' },
  secret: { zh: '密钥' },
  credential: { zh: '凭证' },
  token: { zh: '令牌' },
  annotated: { zh: '带注解类型', note: 'Python typing 的类型注解' },
  msgs: { zh: '消息列表' },
  calls: { zh: '调用' },
  call: { zh: '调用' },
  completions: { zh: '补全' },
  session: { zh: '会话' },
  cookie: { zh: 'Cookie' },
  header: { zh: '请求头' },
  body: { zh: '请求体' },
  status_code: { zh: '状态码' },
  endpoint: { zh: '端点' },
  middleware: { zh: '中间件' },
  timeout: { zh: '超时' },
  retry: { zh: '重试' },
  fallback: { zh: '回退' },
  deprecated: { zh: '已弃用' },
  legacy: { zh: '遗留' },
  bootstrap: { zh: '引导启动' },
  lifecycle: { zh: '生命周期' },
  concurrency: { zh: '并发' },
  parallelism: { zh: '并行' },
  throughput: { zh: '吞吐量' },
  latency: { zh: '延迟' },
  benchmark: { zh: '基准测试' },
  profiling: { zh: '性能分析' },
  debugger: { zh: '调试器' },
  breakpoint: { zh: '断点' },
  stacktrace: { zh: '调用栈' },
  log: { zh: '日志' },
  logger: { zh: '日志记录器' },
  tracing: { zh: '链路追踪' },
  metric: { zh: '指标' },
  alert: { zh: '告警' },
  sandbox: { zh: '沙箱' },
  container: { zh: '容器' },
  virtualization: { zh: '虚拟化' },
  deployment: { zh: '部署' },
  rollback: { zh: '回滚' },
  cluster: { zh: '集群' },
  node: { zh: '节点' },
  replica: { zh: '副本' },
  shard: { zh: '分片' },
  partition: { zh: '分区' },
  replication: { zh: '复制' },
  consistency: { zh: '一致性' },
  durability: { zh: '持久性' },
  availability: { zh: '可用性' },
  partition_tolerance: { zh: '分区容错' },
  load_balancer: { zh: '负载均衡器' },
  gateway: { zh: '网关' },
  firewall: { zh: '防火墙' },
  tunnel: { zh: '隧道' },
  handshake: { zh: '握手' },
  heartbeat: { zh: '心跳' },
  keepalive: { zh: '保活' },
  upstream: { zh: '上游' },
  downstream: { zh: '下游' },
  pipeline: { zh: '流水线' },
  workflow: { zh: '工作流' },
  scheduler: { zh: '调度器' },
  dispatcher: { zh: '分发器' },
  broker: { zh: '消息代理' },
  producer: { zh: '生产者' },
  consumer: { zh: '消费者' },
  topic: { zh: '主题' },
  subscription: { zh: '订阅' },
  ack: { zh: '确认' },
  idempotent: { zh: '幂等' },
  retry_backoff: { zh: '退避重试' },
  circuit_breaker: { zh: '熔断器' },
  rate_limit: { zh: '限流' },
  quota: { zh: '配额' },
  throttle: { zh: '节流' },
  debounce: { zh: '防抖' },
}

/* ---------- 点号/下划线路径：整体翻译，避免拆成半中半英 ---------- */
// key 用「原文小写、保留点号和下划线」，优先级高于拆词
const PATH_PHRASES = {
  'chat.completions.create': { zh: '对话补全创建', note: 'OpenAI 兼容接口' },
  'mcp_client.call_tool': { zh: 'MCP 客户端.调用工具' },
  'msgs[-1].tool_calls': { zh: '最后一条消息的工具调用' },
  'main.py': { zh: '主程序文件' },
  'human': { zh: '用户消息', note: 'LangGraph 中 human 指用户输入' },
}

/* ---------- 常见缩写：拆词后的单词映射 ---------- */
const WORDS = {
  // 通用
  get: '获取', set: '设置', add: '添加', remove: '移除', update: '更新', delete: '删除',
  create: '创建', build: '构建', init: '初始化', reset: '重置', load: '加载', save: '保存',
  read: '读取', write: '写入', copy: '复制', move: '移动', clone: '克隆', clear: '清空',
  find: '查找', search: '搜索', filter: '过滤', sort: '排序', reverse: '反转', join: '连接',
  split: '拆分', replace: '替换', insert: '插入', push: '压入', pop: '弹出', shift: '移出',
  peek: '查看', has: '是否含有', is: '是否为', can: '能否', should: '是否应该',
  to: '转', from: '从', into: '转入', with: '带', without: '不带', for: '用于',
  convert: '转换', transform: '变换', parse: '解析', format: '格式化', render: '渲染',
  serialize: '序列化', deserialize: '反序列化', bind: '绑定', unbind: '解绑',
  const: '常量', new: '新建', sanitizer: '净化器', sanitize: '净化',
  // 数据结构
  list: '列表', dict: '字典', map: '映射', set: '集合', tuple: '元组', array: '数组',
  object: '对象', item: '项', element: '元素', entry: '条目', record: '记录', key: '键',
  value: '值', field: '字段', property: '属性', attribute: '属性', member: '成员',
  length: '长度', size: '大小', count: '数量', capacity: '容量', offset: '偏移',
  limit: '限制', total: '总数', sum: '总和', min: '最小', max: '最大',
  // 缩写
  msg: '消息', messages: '消息', num: '数量', number: '数量', idx: '索引', index: '索引',
  id: '标识', ids: '标识列表', ctx: '上下文', context: '上下文', cfg: '配置', config: '配置',
  conf: '配置', opts: '选项', options: '选项', opt: '选项', params: '参数', param: '参数',
  args: '参数', arg: '参数', kw: '关键字', kwargs: '关键字参数', ret: '返回值',
  result: '结果', res: '结果', val: '值', var: '变量', vars: '变量', tmp: '临时',
  temp: '临时', buf: '缓冲', cache: '缓存', db: '数据库', api: '接口', uri: '资源标识',
  url: '网址', http: 'HTTP', json: 'JSON', xml: 'XML', yaml: 'YAML', csv: 'CSV',
  sql: 'SQL', os: '操作系统', io: '输入输出', cpu: 'CPU', mem: '内存',
  prev: '上一个', next: '下一个', cur: '当前', current: '当前', last: '最后', first: '首个',
  begin: '开始', end: '结束', start: '开始', stop: '停止', finish: '完成',
  state: '状态', status: '状态', mode: '模式', type: '类型', kind: '种类',
  data: '数据', info: '信息', meta: '元数据', payload: '载荷', content: '内容',
  raw: '原始', input: '输入', output: '输出', in: '输入', out: '输出',
  // AI / 图
  agent: '智能体', graph: '图', edge: '边', route: '路由', router: '路由节点',
  llm: '大模型', model: '模型', prompt: '提示词', completion: '补全', chat: '对话',
  tool: '工具', tools: '工具', memory: '记忆', knowledge: '知识', human: '人类',
  assistant: '助手', system: '系统', user: '用户', role: '角色', history: '历史',
  thread: '线程', checkpoint: '检查点', saver: '存储器', react: '推理行动循环',
  trim: '裁剪', keep: '保留', num: '数量', openai: 'OpenAI', deepseek: 'DeepSeek',
  langgraph: 'LangGraph', mcp: 'MCP', client: '客户端', server: '服务端',
  request: '请求', response: '响应', stream: '流', event: '事件', handler: '处理器',
  // 工程
  file: '文件', path: '路径', dir: '目录', folder: '文件夹', ext: '扩展名',
  name: '名称', title: '标题', label: '标签', desc: '描述', note: '备注',
  code: '代码', source: '源码', target: '目标', origin: '来源', dest: '目的地',
  error: '错误', err: '错误', warn: '警告', debug: '调试', trace: '追踪',
  log: '日志', test: '测试', spec: '规格', mock: '模拟', stub: '桩', fixture: '夹具',
  version: '版本', build: '构建', release: '发布', deploy: '部署', env: '环境',
  token: '令牌', auth: '认证', permission: '权限', role: '角色', scope: '范围',
}

/* ---------- 专名：保持原文，不翻译 ---------- */
const PROPER = new Set([
  'langgraph', 'deepseek', 'openai', 'chatgpt', 'gpt', 'claude', 'gemini', 'qwen',
  'react', 'mcp', 'http', 'https', 'json', 'xml', 'yaml', 'csv', 'sql', 'utf8',
  'api', 'ui', 'ux', 'id', 'url', 'uri', 'cpu', 'gpu', 'os', 'io', 'sdk', 'dll',
  'exe', 'nsis', 'sha', 'md5', 'aes', 'sm2', 'sm4', 'hmac', 'base64', 'pem',
  'python', 'javascript', 'typescript', 'rust', 'tauri', 'vite', 'curl', 'nginx',
])

/* ---------- 工具函数 ---------- */

// 归一化：去掉非字母数字下划线，转小写
function normalize(name) {
  return String(name || '').replace(/[^A-Za-z0-9_]/g, '').toLowerCase()
}

// 拆标识符：支持 snake_case / camelCase / PascalCase / 全大写 / 数字边界
function splitIdentifier(name) {
  const raw = String(name || '').trim()
  if (!raw) return []
  let parts = raw
    // 在「小写/数字」与「大写」之间插入空格
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    // 在连续大写+小写前断开（如 OPENAITools → OPENAI Tools）
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    // 下划线、连字符、点、空格、方括号都当分隔符
    .replace(/[_\-.\[\]\s(){}"':,=]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  // 全大写词按原样保留（如 OPENAI / MCP）
  return parts
}

// 查单个词：短语词典 > 专名 > 单词表；都没有返回 null（留给 AI）
function lookupWord(part) {
  const key = part.toLowerCase()
  if (PHRASES[key]) return PHRASES[key].zh
  if (PROPER.has(key)) return part
  if (WORDS[key]) return WORDS[key]
  return null
}

// 拆词并保留每词译文：zh 为 null 表示词典没兜住、待 AI 补
function buildWords(original) {
  return splitIdentifier(original).map((part) => {
    const proper = PROPER.has(part.toLowerCase())
    return { en: part, zh: proper ? part : lookupWord(part), proper }
  })
}

// 翻译单个标识符，返回 { original, zh, note, words, source }
// words 保留「英文原词 → 中文」的逐词对应，供输出层拼拆解
function translateIdentifier(name) {
  const original = String(name || '').trim()
  const norm = normalize(original)
  if (!norm) return null

  // 0) 路径级精确匹配（保留点号/下划线原文的写法）
  const rawKey = original.toLowerCase()
  if (PATH_PHRASES[rawKey]) {
    return { original, ...PATH_PHRASES[rawKey], words: buildWords(original), source: 'path' }
  }

  // 1) 整词精确匹配
  if (PHRASES[norm]) {
    return { original, ...PHRASES[norm], words: buildWords(original), source: 'phrase' }
  }

  // 2) 专名保持原文
  if (PROPER.has(norm)) {
    return {
      original, zh: original, note: '专名，保留原文',
      words: [{ en: original, zh: original, proper: true }],
      source: 'proper',
    }
  }

  // 3) 拆词逐个翻译
  const words = buildWords(original)
  if (!words.length) return null
  const unknown = words.filter((w) => w.zh === null).map((w) => w.en)
  const zh = words.map((w) => w.zh ?? w.en).join('')
  return {
    original,
    zh,
    words,
    note: unknown.length ? `未收录：${unknown.join(', ')}` : '',
    source: 'split',
  }
}

// 输出一行：整体译文在前，多词标识符追加括号拆解，帮助记忆和理解。
// 例：ScrapeDiagnosisReport → 爬取诊断报告（Scrape 爬取 + Diagnosis 诊断 + Report 报告）
function formatRow(p, { aiPending = false } = {}) {
  const zh = p.zh ?? p.words.map((w) => w.zh ?? w.en).join('')
  let line = `${p.name} → ${zh}`
  // 拆解只在「多词且每词都有译文」时展示，避免出现残缺的半成品
  if (p.words.length > 1 && p.words.every((w) => w.zh)) {
    // 专名（id / openai 等）拆解里保留原词即可，不重复一遍
    const parts = p.words.map((w) => (w.proper ? w.en : `${w.en} ${w.zh}`))
    line += `（${parts.join(' + ')}）`
  }
  if (p.note) line += `  · ${p.note}`
  // 仅 AI 流程标注：整条里一个有效译文都没有（且非专名）才算失败
  const hasAny = p.words.some((w) => w.zh && !w.proper)
  if (aiPending && !hasAny && !PROPER.has(normalize(p.name))) line += '  · AI 未返回译文'
  return line
}

// 从文本中抽取英文标识符（含点号/下划线），去重保序
function extractNames(text) {
  const found = []
  const seen = new Set()
  const re = /[A-Za-z][A-Za-z0-9_.]*/g
  let match
  while ((match = re.exec(text)) !== null) {
    let name = match[0]
    // 去掉尾部孤立的点
    name = name.replace(/\.+$/, '')
    const key = name.toLowerCase()
    if (!name || seen.has(key)) continue
    // 跳过纯停用词
    if (['the', 'and', 'for', 'with', 'from', 'this', 'that', 'you', 'are'].includes(key)) continue
    seen.add(key)
    found.push(name)
  }
  return found
}

// 主入口：离线翻译，返回中英对照 + 逐词拆解
function translateOffline(text) {
  const names = extractNames(text)
  if (!names.length) return '未识别到英文标识符，请粘贴变量名、缩写或代码。'

  const rows = []
  for (const name of names) {
    const r = translateIdentifier(name)
    if (!r) continue
    rows.push(formatRow({ name: r.original, zh: r.zh, note: r.note, words: r.words }))
  }
  if (!rows.length) return '未识别到英文标识符，请粘贴变量名、缩写或代码。'

  return [
    `识别 ${rows.length} 个标识符 · 离线术语库`,
    '',
    ...rows,
  ].join('\n')
}

// AI 请求：Tauri 环境走 Rust 后端（绕开 WebView2 的 CORS 限制），
// 浏览器环境（开发/测试）保留 fetch 兜底。
async function translateAI(text, promptOverride) {
  const cfg = getConfig()
  const base = String(cfg.baseUrl || '').replace(/\/+$/, '')
  const model = cfg.model || 'glm-4-flash'
  const temperature = cfg.temperature ?? 0.1
  const systemPrompt = promptOverride || cfg.systemPrompt

  // 原生窗口：用 Tauri command 由后端发请求，彻底绕开 CORS
  if (typeof window !== 'undefined' && window.__TAURI_INTERNALS__) {
    const { invoke } = await import('@tauri-apps/api/core')
    const result = await invoke('ai_translate', {
      baseUrl: base,
      apiKey: cfg.apiKey,
      model,
      systemPrompt,
      text,
      temperature,
    })
    return String(result).trim()
  }

  // 浏览器兜底（仅开发/测试用；智谱接口无 CORS 头，实际会失败）
  const body = {
    model,
    temperature,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: text },
    ],
  }
  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`AI 请求失败：HTTP ${response.status}`)
  const data = await response.json()
  const content = data?.choices?.[0]?.message?.content
  if (!content) throw new Error('AI 返回内容为空')
  return String(content).trim()
}

// 清理 AI 输出里的装饰符号（反引号、markdown 列表符等）
function cleanTerm(s) {
  return String(s || '').trim().replace(/^[-*`\s]+|[-*`\s]+$/g, '')
}

// 逐词提问的极简 prompt。
// 实测：免费档擅长「单个词直译」，但让它一次生成整段对照表会复读原文、
// 只翻部分词、甚至自造「混淆 → 混淆」这类格式。所以改为逐词问、只收译文。
const WORD_PROMPT = '把编程英文术语译成中文，只输出中文译文，不要解释，不要重复英文。'
const MAX_AI_WORDS = 24

// 把 AI 对单个词的回答收敛成干净译文；空 / 复读原文 / 非中文一律判为未识别
function normalizeWordAnswer(raw, word) {
  let s = String(raw || '').trim()
  if (!s) return null
  s = s.split('\n')[0].trim()
  s = s.replace(/^(?:译文|中文|翻译|含义)[:：]\s*/, '')
  s = s.replace(/\s*(?:→|->|=>).*$/, '') // 兼容自造的「混淆 → 混淆」
  s = cleanTerm(s).replace(/^[「『"']+|[」』"']+$/g, '').trim()
  s = s.replace(/[。.;；,，]+$/, '')
  if (!s || s.toLowerCase() === word.toLowerCase()) return null
  if (!/[一-鿿]/.test(s)) return null
  return s
}

async function aiTranslateWord(word) {
  const raw = await translateAI(word, WORD_PROMPT)
  return normalizeWordAnswer(raw, word)
}

// 受限并发池：避免免费档限流，同时不让逐词请求串行慢到不可用
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++
      try { out[idx] = await fn(items[idx], idx) }
      catch { out[idx] = null }
    }
  })
  await Promise.all(workers)
  return out
}

// 主翻译流程：词典优先保证高频词零错译，生僻词逐词问 AI，再拼「整体 + 拆解」。
async function resolveTranslation(text) {
  const names = extractNames(text)
  if (!names.length) return '未识别到英文标识符，请粘贴变量名、缩写或代码。'

  const cfg = getConfig()
  const pureAI = cfg.dictionaryGuard === false
  const plan = []
  for (const name of names) {
    const r = translateIdentifier(name)
    if (!r) continue
    const dictHit = ['phrase', 'path', 'proper'].includes(r.source) ||
      (r.source === 'split' && !r.note.includes('未收录'))
    if (!pureAI && dictHit) {
      plan.push({ name: r.original, zh: r.zh, note: r.note, words: r.words })
      continue
    }
    // 词典没兜住：已有序译文保留，空缺的词逐个问 AI（专名永远保留原文）
    const words = r.words.map((w) => ({ ...w, zh: pureAI && !w.proper ? null : w.zh }))
    plan.push({ name: r.original, zh: null, note: r.note, words })
  }

  // 汇总所有待翻译单词，去重后受限并发请求
  const pendingMap = new Map()
  for (const p of plan) {
    for (const w of p.words) {
      if (w.zh === null && !pendingMap.has(w.en.toLowerCase())) {
        pendingMap.set(w.en.toLowerCase(), w)
      }
    }
  }
  const pending = [...pendingMap.values()].slice(0, MAX_AI_WORDS)

  let failedRequests = 0
  if (pending.length) {
    await mapLimit(pending, 4, async (w) => {
      try {
        const zh = await aiTranslateWord(w.en)
        if (zh) w.zh = zh
        else failedRequests++
      } catch { failedRequests++ }
    })
  }
  // 全部请求都失败 = 网络或 key 坏了，交给外层回退离线并提示
  if (pending.length && failedRequests === pending.length) {
    throw new Error('AI 请求全部失败，请检查网络或 API Key')
  }

  return plan.map((p) => {
    // 所有词都有译文后，「未收录」提示已过时，拆解本身足以说明
    if (p.words.every((w) => w.zh)) p.note = ''
    return formatRow(p, { aiPending: true })
  }).join('\n')
}

/* ==================== 中译英：中文术语 → 英文 ==================== */

const HAS_ZH = /[一-鿿]/

// 反向词典：把英文词典（PHRASES / WORDS）翻过来建「纯中文 → 英文」索引。
// 只收纯汉字词条（不含空格、斜杠、英文）；同一个中文有多个英文时取更长的
// 标准名（config 优先于 cfg、error 优先于 err），缩写/复数靠下面的偏好表纠正。
const ZH_INDEX = new Map()
for (const source of [PHRASES, WORDS]) {
  for (const [en, value] of Object.entries(source)) {
    const zh = typeof value === 'string' ? value : value?.zh
    if (!zh || !/^[一-鿿]{1,8}$/.test(zh)) continue
    if (PROPER.has(en)) continue
    const prev = ZH_INDEX.get(zh)
    if (!prev || en.length > prev.length) ZH_INDEX.set(zh, en)
  }
}
// 冲突词的偏好取值：缩写/复数/歧义词人工定为标准术语
const ZH_PREFER = {
  复制: 'copy', 调用: 'call', 消息: 'message', 变量: 'var', 工具: 'tool',
  补全: 'completion', 参数: 'parameter', 数量: 'count', 开始: 'start', 状态: 'status',
  属性: 'property', 临时: 'temp', 当前: 'current', 索引: 'index',
}
for (const [zh, en] of Object.entries(ZH_PREFER)) ZH_INDEX.set(zh, en)

// 抽取中文条目：按空白与常见标点切分，只保留含中文的条目（去重保序）
function extractZhTerms(text) {
  const raw = String(text || '').split(/[\s,，。；;：:!！?？、\/\\|]+/)
  const seen = new Set()
  const out = []
  for (const part of raw) {
    const term = part.trim()
    if (!term || !HAS_ZH.test(term) || seen.has(term)) continue
    seen.add(term)
    out.push(term)
  }
  return out
}

// 用反向词典对中文条目做最长匹配切分：
// 命中的段带英文译文，未命中的汉字串留给 AI 整条翻译
function splitChineseTerm(term) {
  const chars = [...term]
  const pieces = []
  let pending = ''
  let i = 0
  while (i < chars.length) {
    let hit = null
    for (let len = Math.min(8, chars.length - i); len >= 1; len--) {
      const candidate = chars.slice(i, i + len).join('')
      if (ZH_INDEX.has(candidate)) {
        hit = { zh: candidate, en: ZH_INDEX.get(candidate), len }
        break
      }
    }
    if (hit) {
      if (pending) { pieces.push({ zh: pending, en: null }); pending = '' }
      pieces.push({ zh: hit.zh, en: hit.en })
      i += hit.len
    } else {
      pending += chars[i]
      i += 1
    }
  }
  if (pending) pieces.push({ zh: pending, en: null })
  return pieces
}

// 中译英逐条提问的 prompt（与英译中单词语义对称）
const ZH_WORD_PROMPT = '把编程领域的中文术语译成英文，只输出英文译文，不要解释，不要输出中文。'

// 收敛 AI 的中译英回答：空 / 复读原文 / 仍含中文 / 无英文字母一律判为未识别
function normalizeZhAnswer(raw, term) {
  let s = String(raw || '').trim()
  if (!s) return null
  s = s.split('\n')[0].trim()
  s = s.replace(/^(?:译文|英文|翻译|含义|English|Translation)[:：]\s*/i, '')
  s = s.replace(/\s*(?:→|->|=>).*$/, '')
  s = cleanTerm(s).replace(/^[「『"'`]+|[」』"'`]+$/g, '').trim()
  s = s.replace(/[。.;；,，]+$/, '')
  if (!s || HAS_ZH.test(s)) return null
  if (s.toLowerCase() === String(term).toLowerCase()) return null
  if (!/[A-Za-z]/.test(s)) return null
  return s
}

async function aiTranslateZhTerm(term) {
  const raw = await translateAI(term, ZH_WORD_PROMPT)
  return normalizeZhAnswer(raw, term)
}

// 中译英单行输出：词典整条命中带拆解，AI 整条命中直接出，都没有则标注未收录
function formatZhRow(p) {
  if (p.source === 'dict') {
    const breakdown = p.pieces.length > 1
      ? `（${p.pieces.map((x) => `${x.zh} ${x.en}`).join(' + ')}）`
      : ''
    return `${p.term} → ${p.en}${breakdown}`
  }
  if (p.source === 'ai') return `${p.term} → ${p.en}`
  const known = p.pieces.filter((x) => x.en)
  const missing = p.pieces.filter((x) => !x.en).map((x) => x.zh)
  const en = known.map((x) => x.en).join(' ')
  if (!missing.length && known.length) {
    const breakdown = p.pieces.length > 1
      ? `（${p.pieces.map((x) => `${x.zh} ${x.en}`).join(' + ')}）`
      : ''
    return `${p.term} → ${en}${breakdown}`
  }
  return `${p.term} → ${en || p.term}  · 未收录：${missing.join('、')}`
}

// 中译英主流程：反向词典优先整条命中；没兜住的条目问 AI 整条译；全失败交外层回退离线
async function resolveZhTranslation(text) {
  const terms = extractZhTerms(text)
  if (!terms.length) return '未识别到中文术语，请粘贴中文术语或短语。'

  const cfg = getConfig()
  const pureAI = cfg.dictionaryGuard === false
  const plan = terms.map((term) => {
    const pieces = splitChineseTerm(term)
    const fullHit = pieces.length > 0 && pieces.every((x) => x.en)
    if (fullHit && !pureAI) {
      return { term, pieces, en: pieces.map((x) => x.en).join(' '), source: 'dict' }
    }
    return { term, pieces, en: null, source: null }
  })

  const pending = plan.filter((p) => !p.source).slice(0, MAX_AI_WORDS)
  let failedRequests = 0
  if (pending.length) {
    await mapLimit(pending, 4, async (p) => {
      try {
        const answer = await aiTranslateZhTerm(p.term)
        if (answer) { p.en = answer; p.source = 'ai' }
        else failedRequests++
      } catch { failedRequests++ }
    })
  }
  if (pending.length && failedRequests === pending.length) {
    throw new Error('AI 请求全部失败，请检查网络或 API Key')
  }

  return plan.map(formatZhRow).join('\n')
}

// 中译英离线入口：只用反向词典最长匹配，未命中标注未收录
function translateZhOffline(text) {
  const terms = extractZhTerms(text)
  if (!terms.length) return '未识别到中文术语，请粘贴中文术语或短语。'

  const rows = terms.map((term) => {
    const pieces = splitChineseTerm(term)
    const fullHit = pieces.length > 0 && pieces.every((x) => x.en)
    if (fullHit) {
      return formatZhRow({ term, pieces, en: pieces.map((x) => x.en).join(' '), source: 'dict' })
    }
    return formatZhRow({ term, pieces, en: null, source: null })
  })
  return [`识别 ${rows.length} 个中文术语 · 离线术语库`, '', ...rows].join('\n')
}

// 对外统一入口：AI 开着时走「词典 + 逐词 AI」；失败自动回退离线，保证不白屏
async function translate(text) {
  const zhMode = HAS_ZH.test(String(text))
  if (!aiEnabled()) return zhMode ? translateZhOffline(text) : translateOffline(text)
  try {
    return zhMode ? await resolveZhTranslation(text) : await resolveTranslation(text)
  } catch (error) {
    const detail = error instanceof Error ? error.message : ''
    const offline = zhMode ? translateZhOffline(text) : translateOffline(text)
    return `${offline}\n\n（AI 请求失败，已回退离线术语库：${detail}）`
  }
}

function aiEnabled() {
  const cfg = getConfig()
  return Boolean(cfg.enabled && cfg.apiKey)
}

export { translate, translateOffline, translateIdentifier, aiEnabled, getConfig, saveConfig, resetConfig, sourceLabel }
