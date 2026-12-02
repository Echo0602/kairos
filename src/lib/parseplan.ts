import { pad2 } from './date'

export type DraftEntry =
  | { kind: 'event'; title: string; startHM: string; endHM: string | null }
  | { kind: 'item'; title: string }

const TIME_RANGE = /(\d{1,2})\s*[:：]\s*(\d{2})\s*[-~–—至到]\s*(\d{1,2})\s*[:：]\s*(\d{2})/
const TIME_SINGLE = /(\d{1,2})\s*[:：]\s*(\d{2})/

function hm(h: string, m: string): string {
  return `${pad2(Math.min(23, Number(h)))}:${pad2(Math.min(59, Number(m)))}`
}

/** 把一段自由文本（OCR 结果或粘贴的消息）拆成计划草稿：带时刻的行建定时事件，其余建临时项。 */
export function parsePlanText(text: string): DraftEntry[] {
  const out: DraftEntry[] = []
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim()
    if (!line) continue
    line = line.replace(/^[\d一二三四五六七八九十]{1,2}\s*[.、)）]\s*/, '')
    line = line.replace(/^[-•*·◦○□]+\s*/, '')
    line = line.trim()
    if (!line) continue

    const range = line.match(TIME_RANGE)
    if (range) {
      const title = line.replace(range[0], '').replace(/^[-~–—:：,，、\s]+/, '').trim()
      out.push({
        kind: 'event',
        title: title || line,
        startHM: hm(range[1], range[2]),
        endHM: hm(range[3], range[4]),
      })
      continue
    }
    const single = line.match(TIME_SINGLE)
    if (single && Number(single[1]) < 24) {
      const title = line.replace(single[0], '').replace(/^[-~–—:：,，、\s]+/, '').trim()
      out.push({ kind: 'event', title: title || line, startHM: hm(single[1], single[2]), endHM: null })
      continue
    }
    out.push({ kind: 'item', title: line })
  }
  return out
}
