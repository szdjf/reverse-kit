// 纯计算层：不碰 DOM。所有函数在内存中完成，不联网、不写盘。
import CryptoJS from 'crypto-js'
import smCrypto from 'sm-crypto'
const { sm2, sm3, sm4 } = smCrypto

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const OFFSET = 8 * 60 * 60 * 1000

/* ============ 通用 ============ */

export function byteLength(text) {
  return encoder.encode(text ?? '').length
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/* ============ Base64 编解码（FR-03） ============ */

function binaryToBase64(bin) {
  let out = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bin.length; i += CHUNK) out += btoa(bin.slice(i, i + CHUNK))
  return out
}

export function b64Encode(text, { urlSafe = false, wrap = false } = {}) {
  const bytes = encoder.encode(text ?? '')
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  let out = binaryToBase64(bin)
  if (urlSafe) out = out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  if (wrap) out = out.replace(/(.{76})/g, '$1\n').replace(/\n$/, '')
  return { text: out, paddingAdded: 0 }
}

export function b64Decode(input, { urlSafe = false, autoPad = true } = {}) {
  let s = String(input ?? '').replace(/\s+/g, '')
  if (urlSafe) s = s.replace(/-/g, '+').replace(/_/g, '/')

  const body = s.replace(/=+$/, '')
  const existing = s.length - body.length
  const r = body.length % 4
  if (r === 1) throw new Error('长度不合法，补 = 也无法修复')

  const needed = r === 0 ? 0 : 4 - r
  const toAdd = autoPad ? Math.max(0, needed - existing) : 0
  const final = body + '='.repeat(existing + toAdd)

  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(final) || final.length % 4 !== 0) {
    throw new Error('不是合法的 Base64 字符串')
  }

  let bin
  try { bin = atob(final) } catch { throw new Error('不是合法的 Base64 字符串') }
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  let text
  try { text = decoder.decode(bytes) } catch { throw new Error('解码结果不是合法 UTF-8 文本') }
  return { text, paddingAdded: toAdd }
}

/* ============ 时间戳（FR-02） ============ */

export function tsToBeijing(raw) {
  const s = String(raw ?? '').trim()
  if (!/^\d{10}$/.test(s) && !/^\d{13}$/.test(s)) {
    throw new Error('仅支持 10 位秒级或 13 位毫秒级时间戳')
  }
  const ms = s.length === 10 ? Number(s) * 1000 : Number(s)
  return formatBeijing(ms)
}

export function formatBeijing(ms) {
  const d = new Date(ms + OFFSET)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
}

export function beijingToTs(raw) {
  const s = String(raw ?? '').trim()
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2}):(\d{1,2})$/)
  if (!m) throw new Error('请输入 2026-05-28 12:02:53 格式的北京时间')
  const nums = m.slice(1).map(Number)
  const utc = Date.UTC(nums[0], nums[1] - 1, nums[2], nums[3], nums[4], nums[5])
  const d = new Date(utc)
  if (d.getUTCMonth() !== nums[1] - 1 || d.getUTCDate() !== nums[2] || d.getUTCHours() !== nums[3]) {
    throw new Error('日期时间不合法')
  }
  const ms = utc - OFFSET
  return { sec: Math.floor(ms / 1000), ms }
}

/* ============ curl 转 requests（FR-01） ============ */

function tokenizeCurl(input) {
  const tokens = []
  let cur = ''
  let quote = null
  let escape = false
  const s = String(input).replace(/\\\r?\n/g, ' ')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (escape) { cur += ch; escape = false; continue }
    if (ch === '\\' && quote !== "'") { escape = true; continue }
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (/\s/.test(ch)) {
      if (cur) { tokens.push(cur); cur = '' }
      continue
    }
    cur += ch
  }
  if (cur) tokens.push(cur)
  return tokens
}

function pyStr(s) {
  return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r') + '"'
}

function dictLines(obj, indent = '    ') {
  return Object.entries(obj).map(([k, v]) => `${indent}${pyStr(k)}: ${pyStr(v)},`).join('\n')
}

export function curlToRequests(input) {
  const tokens = tokenizeCurl(input)
  const warnings = []
  let method = null
  let url = ''
  const headers = {}
  const cookies = {}
  let body = null
  let bodyRaw = false
  let proxy = ''
  let insecure = false
  const form = {}

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    const next = () => tokens[++i] || ''
    if (t === 'curl') continue
    if (t === '-X' || t === '--request') method = next().toUpperCase()
    else if (t.startsWith('--request=')) method = t.slice(10).toUpperCase()
    else if (t === '-H' || t === '--header') {
      const h = next()
      const idx = h.indexOf(':')
      if (idx > 0) {
        const k = h.slice(0, idx).trim()
        const v = h.slice(idx + 1).trim()
        if (k.toLowerCase() === 'cookie') {
          v.split(';').forEach((pair) => {
            const p = pair.trim()
            const eq = p.indexOf('=')
            if (eq > 0) cookies[p.slice(0, eq).trim()] = p.slice(eq + 1).trim()
          })
        } else headers[k] = v
      }
    } else if (t.startsWith('--header=')) {
      const h = t.slice(9); const idx = h.indexOf(':')
      if (idx > 0) headers[h.slice(0, idx).trim()] = h.slice(idx + 1).trim()
    } else if (t === '-b' || t === '--cookie') {
      next().split(';').forEach((pair) => {
        const p = pair.trim(); const eq = p.indexOf('=')
        if (eq > 0) cookies[p.slice(0, eq).trim()] = p.slice(eq + 1).trim()
      })
    } else if (t === '-A' || t === '--user-agent') headers['User-Agent'] = next()
    else if (t === '-e' || t === '--referer') headers['Referer'] = next()
    else if (t === '-d' || t === '--data' || t === '--data-raw' || t === '--data-binary') body = next()
    else if (t === '--data-urlencode') {
      const d = next(); const eq = d.indexOf('=')
      if (eq > 0) form[d.slice(0, eq)] = d.slice(eq + 1); else bodyRaw = true
    } else if (t === '-F' || t === '--form') {
      const f = next(); const eq = f.indexOf('=')
      if (eq > 0 && !f.slice(eq + 1).startsWith('@')) form[f.slice(0, eq)] = f.slice(eq + 1)
      else warnings.push(`未处理 multipart 字段: ${f}`)
    } else if (t === '-x' || t === '--proxy') proxy = next()
    else if (t === '-k' || t === '--insecure') insecure = true
    else if (t === '--compressed') headers['Accept-Encoding'] = 'gzip, deflate, br'
    else if (t === '-u' || t === '--user') warnings.push('-u/--user 需手动补 auth 参数')
    else if (t === '-L' || t === '--location' || t === '-v' || t === '--verbose' || t === '-s' || t === '--silent') { /* 无需映射 */ }
    else if (t.startsWith('-')) warnings.push(`未识别参数: ${t}`)
    else if (!url) url = t
    else warnings.push(`未识别位置参数: ${t}`)
  }

  let finalUrl = url
  const params = {}
  try {
    const u = new URL(url)
    u.searchParams.forEach((v, k) => { params[k] = v })
    u.search = ''
    finalUrl = u.toString()
  } catch { /* 保留原样 */ }

  const verb = method || (body !== null || Object.keys(form).length ? 'POST' : 'GET')
  const ctype = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] || ''
  const isJson = /json/i.test(ctype)
  const isForm = /x-www-form-urlencoded/i.test(ctype) || Object.keys(form).length > 0

  const kw = []
  if (Object.keys(headers).length) kw.push('headers=headers')
  if (Object.keys(cookies).length) kw.push('cookies=cookies')
  if (Object.keys(params).length) kw.push('params=params')
  if (body !== null || Object.keys(form).length) {
    if (isJson) kw.push('json=payload')
    else kw.push('data=payload')
  }
  if (proxy) kw.push('proxies=proxies')
  if (insecure) kw.push('verify=False')

  const lines = ['import requests', '']
  const addDict = (name, obj) => {
    if (!obj || !Object.keys(obj).length) return
    lines.push(`${name} = {`, dictLines(obj), '}', '')
  }
  addDict('headers', headers)
  addDict('cookies', cookies)
  addDict('params', params)

  let payloadExpr = null
  if (body !== null) {
    if (isJson) payloadExpr = body
    else if (isForm) {
      const data = {}
      String(body).split('&').forEach((pair) => {
        const eq = pair.indexOf('=')
        if (eq > 0) data[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '))
      })
      addDict('payload', data)
    } else {
      lines.push(`payload = ${pyStr(body)}`, '')
      payloadExpr = body
    }
  } else if (Object.keys(form).length) addDict('payload', form)
  if (proxy) { lines.push(`proxies = {`, `    "http": ${pyStr(proxy)},`, `    "https": ${pyStr(proxy)},`, '}', '') }

  lines.push(`response = requests.${verb.toLowerCase()}(${pyStr(finalUrl)}${kw.length ? ', ' + kw.join(', ') : ''})`, '', 'print(response.text)')

  const code = warnings.length
    ? warnings.map((w) => `# 未识别: ${w}`).join('\n') + '\n\n' + lines.join('\n')
    : lines.join('\n')
  return { code, warnings }
}

/* ============ 加解密（FR-04 / FR-04B） ============ */

const hashers = {
  MD5: CryptoJS.algo.MD5, SHA1: CryptoJS.algo.SHA1, SHA224: CryptoJS.algo.SHA224,
  SHA256: CryptoJS.algo.SHA256, SHA384: CryptoJS.algo.SHA384, SHA512: CryptoJS.algo.SHA512,
  RIPEMD160: CryptoJS.algo.RIPEMD160
}
const hashFns = {
  MD5: CryptoJS.MD5, SHA1: CryptoJS.SHA1, SHA224: CryptoJS.SHA224,
  SHA256: CryptoJS.SHA256, SHA384: CryptoJS.SHA384, SHA512: CryptoJS.SHA512,
  RIPEMD160: CryptoJS.RIPEMD160
}
const hmacFns = {
  HmacMD5: CryptoJS.HmacMD5, HmacSHA1: CryptoJS.HmacSHA1, HmacSHA224: CryptoJS.HmacSHA224,
  HmacSHA256: CryptoJS.HmacSHA256, HmacSHA384: CryptoJS.HmacSHA384, HmacSHA512: CryptoJS.HmacSHA512
}
const ciphers = {
  AES: CryptoJS.AES, DES: CryptoJS.DES, TripleDES: CryptoJS.TripleDES,
  Blowfish: CryptoJS.Blowfish, Rabbit: CryptoJS.Rabbit, RC4: CryptoJS.RC4
}
const modes = {
  CBC: CryptoJS.mode.CBC, ECB: CryptoJS.mode.ECB, CFB: CryptoJS.mode.CFB,
  OFB: CryptoJS.mode.OFB, CTR: CryptoJS.mode.CTR
}
const paddings = {
  Pkcs7: CryptoJS.pad.Pkcs7, Iso97971: CryptoJS.pad.Iso97971,
  AnsiX923: CryptoJS.pad.AnsiX923, Iso10126: CryptoJS.pad.Iso10126,
  ZeroPadding: CryptoJS.pad.ZeroPadding, NoPadding: CryptoJS.pad.NoPadding
}
const encMap = {
  Utf8: CryptoJS.enc.Utf8, Hex: CryptoJS.enc.Hex,
  Base64: CryptoJS.enc.Base64, Latin1: CryptoJS.enc.Latin1
}

function parseFmt(str, fmt) {
  const s = String(str ?? '')
  if (fmt === 'Hex') {
    const clean = s.replace(/[\s:,-]/g, '')
    if (clean.length % 2) throw new Error('Hex 长度必须为偶数')
    if (!/^[0-9a-f]*$/i.test(clean)) throw new Error('Hex 只能包含 0-9 和 a-f')
    return CryptoJS.enc.Hex.parse(clean)
  }
  if (fmt === 'Base64' || fmt === 'Base64 URL Safe') {
    const b64 = fmt === 'Base64' ? s : s.replace(/-/g, '+').replace(/_/g, '/')
    return CryptoJS.enc.Base64.parse(b64)
  }
  if (fmt === 'Latin1') return CryptoJS.enc.Latin1.parse(s)
  return CryptoJS.enc.Utf8.parse(s)
}

function outFmt(word, fmt) {
  if (fmt === 'Hex') return word.toString(CryptoJS.enc.Hex)
  if (fmt === 'Base64') return word.toString(CryptoJS.enc.Base64)
  if (fmt === 'Base64 URL Safe') return word.toString(CryptoJS.enc.Base64).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  if (fmt === 'Latin1') return word.toString(CryptoJS.enc.Latin1)
  return word.toString(CryptoJS.enc.Utf8)
}

function toBytes(str, fmt) {
  if (fmt === 'Hex') {
    const clean = String(str).replace(/[\s:,-]/g, '')
    if (clean.length % 2) throw new Error('Hex 长度必须为偶数')
    if (!/^[0-9a-f]*$/i.test(clean)) throw new Error('Hex 只能包含 0-9 和 a-f')
    return Uint8Array.from(clean.match(/../g) || [], (h) => parseInt(h, 16))
  }
  if (fmt === 'Base64' || fmt === 'Base64 URL Safe') {
    const b64 = fmt === 'Base64' ? String(str) : String(str).replace(/-/g, '+').replace(/_/g, '/')
    const bin = atob(b64)
    return Uint8Array.from(bin, (c) => c.charCodeAt(0))
  }
  if (fmt === 'Latin1') return Uint8Array.from(String(str), (c) => c.charCodeAt(0) & 0xff)
  return encoder.encode(String(str))
}

function hex(bytes) { return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('') }

export const ALGORITHMS = [
  // 常用编码
  { name: 'Base64', group: '常用', category: 'encoding', needsKey: false, reversible: false },
  { name: 'Base64 URL Safe', group: '常用', category: 'encoding', needsKey: false, reversible: false },
  { name: 'Hex', group: '常用', category: 'encoding', needsKey: false, reversible: false },
  { name: 'URL Encode', group: '常用', category: 'encoding', needsKey: false, reversible: false },
  { name: 'URL Decode', group: '常用', category: 'encoding', needsKey: false, reversible: false },
  // 摘要
  ...Object.keys(hashers).map((name) => ({ name, group: '摘要', category: 'digest', needsKey: false, reversible: false })),
  { name: 'SHA3-224', group: '摘要', category: 'digest', needsKey: false, reversible: false, sha3: 224 },
  { name: 'SHA3-256', group: '摘要', category: 'digest', needsKey: false, reversible: false, sha3: 256 },
  { name: 'SHA3-384', group: '摘要', category: 'digest', needsKey: false, reversible: false, sha3: 384 },
  { name: 'SHA3-512', group: '摘要', category: 'digest', needsKey: false, reversible: false, sha3: 512 },
  { name: 'SM3', group: '摘要', category: 'digest', needsKey: false, reversible: false },
  ...Object.keys(hmacFns).map((name) => ({ name, group: 'HMAC', category: 'hmac', needsKey: true, reversible: false })),
  // 对称
  ...Object.keys(ciphers).map((name) => ({
    name, group: '对称加密', category: 'symmetric', needsKey: true, reversible: true,
    modes: name === 'Rabbit' || name === 'RC4' ? null : ['CBC', 'ECB', 'CFB', 'OFB', 'CTR']
  })),
  { name: 'SM4', group: '对称加密', category: 'symmetric', needsKey: true, reversible: true, modes: ['CBC', 'ECB'] },
  // 非对称
  { name: 'SM2', group: '非对称', category: 'asymmetric', needsKey: true, reversible: true },
  // KDF
  { name: 'PBKDF2', group: '密钥派生', category: 'kdf', needsKey: false, reversible: false },
  { name: 'EvpKDF', group: '密钥派生', category: 'kdf', needsKey: false, reversible: false }
]

export function runAlgorithm(item, ctx) {
  const { text, inputFormat, outputFormat, password, keyFormat, mode, padding, decrypt, iv } = ctx
  const keyWord = password ? parseFmt(password, keyFormat || 'Utf8') : null

  if (item.category === 'encoding') {
    const bytes = toBytes(text, inputFormat)
    if (item.name === 'Base64' || item.name === 'Base64 URL Safe') {
      if (decrypt) {
        const b64 = item.name === 'Base64' ? text : String(text).replace(/-/g, '+').replace(/_/g, '/')
        const bin = atob(b64)
        return decoder.decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
      }
      let out = b64Encode(decoder.decode(bytes)).text
      return item.name === 'Base64 URL Safe' ? out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : out
    }
    if (item.name === 'Hex') return decrypt ? decoder.decode(bytes) : hex(bytes)
    if (item.name === 'URL Encode') return decrypt ? decodeURIComponent(text) : encodeURIComponent(text)
    if (item.name === 'URL Decode') return decrypt ? encodeURIComponent(text) : decodeURIComponent(text)
  }

  if (item.category === 'digest') {
    if (decrypt) throw new Error('摘要算法为单向哈希，不可解密')
    if (item.name === 'SM3') return sm3(text)
    if (item.sha3) return CryptoJS.SHA3(text, { outputLength: item.sha3 }).toString()
    return hashFns[item.name](parseFmt(text, inputFormat)).toString(CryptoJS.enc.Hex)
  }

  if (item.category === 'hmac') {
    if (decrypt) throw new Error('HMAC 为单向校验值，不可解密')
    return hmacFns[item.name](parseFmt(text, inputFormat), keyWord).toString(CryptoJS.enc.Hex)
  }

  if (item.category === 'symmetric') {
    if (!password) throw new Error('需提供密钥')
    const decryptFmt = inputFormat === 'Utf8' ? 'Base64' : inputFormat
    const word = parseFmt(text, decrypt ? decryptFmt : inputFormat)
    // CryptoJS 的 decrypt 只接受 Base64 字符串或 CipherParams，直接传 WordArray 会静默得到空结果
    const cipherInput = decrypt
      ? (decryptFmt === 'Base64' ? String(text) : CryptoJS.enc.Base64.stringify(parseFmt(text, decryptFmt)))
      : null
    if (item.name === 'SM4') {
      if (decrypt) return sm4.decrypt(String(text), password, { mode: mode === 'ECB' ? 'ecb' : 'cbc', iv: iv || undefined, output: 'hex' })
      return sm4.encrypt(text, password, { mode: mode === 'ECB' ? 'ecb' : 'cbc', iv: iv || undefined, output: 'hex' })
    }
    const opts = { mode: modes[mode || 'CBC'], padding: paddings[padding || 'Pkcs7'] }
    if (opts.mode !== modes.ECB) opts.iv = parseFmt(iv || '', keyFormat || 'Utf8')
    if (item.name === 'RC4' || item.name === 'Rabbit') {
      return decrypt
        ? ciphers[item.name].decrypt(cipherInput, keyWord).toString(CryptoJS.enc.Utf8)
        : CryptoJS.enc.Base64.stringify(ciphers[item.name].encrypt(word, keyWord).ciphertext)
    }
    return decrypt
      ? ciphers[item.name].decrypt(cipherInput, keyWord, opts).toString(CryptoJS.enc.Utf8)
      : CryptoJS.enc.Base64.stringify(ciphers[item.name].encrypt(word, keyWord, opts).ciphertext)
  }

  if (item.category === 'asymmetric') {
    const uid = ctx.userId || '1234567812345678'
    const cm = ctx.cipherMode === 'C1C2C3' ? 0 : 1
    if (ctx.signMode) {
      return decrypt
        ? String(sm2.doVerifySignature(text, password, ctx.publicKey || '', { hash: true, userId: uid }))
        : sm2.doSignature(text, password, { hash: true, publicKey: ctx.publicKey || '', userId: uid })
    }
    const pub = normalizePub(ctx.publicKey || '')
    if (decrypt) return sm2.doDecrypt(String(text), password, cm, uid)
    return sm2.doEncrypt(text, pub, cm, uid)
  }

  if (item.category === 'kdf') {
    const bits = Number(ctx.keyLength || 32) * 8
    const salt = parseFmt(ctx.salt || '', ctx.saltFormat || 'Utf8')
    const opts = { keySize: bits / 32, iterations: Number(ctx.iterations || 10000), hasher: hashers[ctx.hash || 'SHA256'] }
    const word = item.name === 'PBKDF2' ? CryptoJS.PBKDF2(password || '', salt, opts) : CryptoJS.EvpKDF(password || '', salt, opts)
    return word.toString(CryptoJS.enc.Hex)
  }

  throw new Error(`${item.name} 暂不支持`)
}

function normalizePub(key) {
  const k = String(key).replace(/[\s:,-]/g, '')
  if (/^[0-9a-fA-F]{128}$/.test(k)) return '04' + k
  return k
}

export function runAll(ctx) {
  const out = {}
  for (const item of ALGORITHMS) {
    if (item.name === 'URL Decode') continue
    if (ctx.decrypt && !item.reversible) continue
    try { out[item.name] = runAlgorithm(item, ctx) }
    catch (e) { out[item.name] = e.message || '计算失败' }
  }
  return out
}
