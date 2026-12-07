import { useRef, useState } from 'react'
import { createWorker } from 'tesseract.js'
import { emptyTodo } from '@/data/types'
import { useStore } from '@/data/store'
import { combineDayTime, fmtDateZh } from '@/lib/date'
import { newId } from '@/lib/id'
import { buildPlan } from '@/lib/plan'
import { parsePlanText, type DraftEntry } from '@/lib/parseplan'
import { Icon } from './Icon'
import { Sheet } from './Sheet'
import { useToast } from '@/hooks/toast'

type Phase = 'input' | 'ocr' | 'drafts'

export function ImportSheet({
  dateKey,
  onClose,
  onImported,
}: {
  dateKey: string
  onClose: () => void
  onImported?: (ids: string[]) => void
}) {
  const store = useStore()
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [mode, setMode] = useState<'image' | 'text'>('image')
  const [text, setText] = useState('')
  const [phase, setPhase] = useState<Phase>('input')
  const [progress, setProgress] = useState(0)
  const [drafts, setDrafts] = useState<DraftEntry[]>([])
  const [checked, setChecked] = useState<boolean[]>([])

  const showDrafts = (list: DraftEntry[]) => {
    if (list.length === 0) {
      toast('没识别到内容，换张清晰点的图，或直接粘贴文字')
      setPhase('input')
      return
    }
    setDrafts(list)
    setChecked(list.map(() => true))
    setPhase('drafts')
  }

  const runOcr = async (file: File) => {
    setPhase('ocr')
    setProgress(0)
    const base = import.meta.env.BASE_URL
    const worker = await createWorker('chi_sim', 1, {
      workerPath: `${base}ocr/worker.min.js`,
      corePath: `${base}ocr`,
      langPath: `${base}ocr`,
      gzip: false,
      logger: (m) => {
        if (m.status === 'recognizing text') setProgress(m.progress)
      },
    })
    try {
      const { data } = await worker.recognize(file)
      showDrafts(parsePlanText(data.text))
    } finally {
      await worker.terminate()
    }
  }

  const doImport = async () => {
    const picked = drafts.filter((_, i) => checked[i])
    if (picked.length === 0) return
    const newIds: string[] = []
    for (const d of picked) {
      if (d.kind === 'item') {
        const id = await store.addItem(dateKey, d.title)
        newIds.push(`item:${id}`)
        continue
      }
      const [h, m] = d.startHM.split(':').map(Number)
      let duration = 60
      if (d.endHM) {
        const [eh, em] = d.endHM.split(':').map(Number)
        let diff = eh * 60 + em - (h * 60 + m)
        if (diff <= 0) diff += 24 * 60
        duration = Math.max(5, diff)
      }
      const id = newId()
      await store.saveTodo({
        ...emptyTodo(Date.now()),
        id,
        kind: 'event',
        title: d.title,
        startAt: combineDayTime(dateKey, h, m),
        durationMin: duration,
        remind: [...store.settings.defaultRemind],
        leadMin: store.settings.defaultLeadMin,
      })
      newIds.push(`occ:${id}:${dateKey}`)
    }
    // 保留来源行顺序：已有条目维持原顺序，刚导入的按勾选顺序接在后面，一起写入当天自定义顺序。
    const cur = await store.getDayOrder(dateKey)
    const existing = buildPlan(store.todos, store.items, dateKey, cur).map((e) => e.id)
    const fullOrder = [...existing, ...newIds]
    await store.setDayOrder(dateKey, fullOrder)
    onImported?.(fullOrder)
    toast(`已把 ${picked.length} 条加入 ${fmtDateZh(dateKey)}`)
    onClose()
  }

  return (
    <Sheet title="导入计划" onClose={onClose}>
      {phase === 'input' && (
        <div className="form">
          <div className="segment">
            <button className={mode === 'image' ? 'on' : ''} onClick={() => setMode('image')}>
              截图识别
            </button>
            <button className={mode === 'text' ? 'on' : ''} onClick={() => setMode('text')}>
              粘贴文字
            </button>
          </div>
          {mode === 'image' ? (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void runOcr(f)
                  e.target.value = ''
                }}
              />
              <button className="btn primary" onClick={() => fileRef.current?.click()}>
                <Icon name="image" size={16} />
                选择图片
              </button>
              <p className="small muted" style={{ margin: 0 }}>
                适合消息截图、课表、通知等打印体文字，手写体识别不了。识别全程在本机完成、不上传；首次需加载约
                6MB 识别包，之后离线可用。
              </p>
            </>
          ) : (
            <>
              <textarea
                className="textarea"
                value={text}
                placeholder={'每行一条，例如：\n8:00-9:40 复变函数课\n下午交实验报告\n14:00 组会'}
                onChange={(e) => setText(e.target.value)}
                style={{ minHeight: 140 }}
              />
              <button className="btn primary" onClick={() => showDrafts(parsePlanText(text))}>
                <Icon name="check" size={16} />
                解析
              </button>
            </>
          )}
          <p className="small muted" style={{ margin: 0 }}>
            带时刻的行会建成定时事件（如 8:00-9:40），其余建成当天的临时计划项。
          </p>
        </div>
      )}

      {phase === 'ocr' && (
        <div style={{ padding: '24px 0', textAlign: 'center' }} className="small muted">
          <div style={{ fontSize: 15, color: 'var(--text)', fontWeight: 650, marginBottom: 8 }}>
            正在识别… {Math.round(progress * 100)}%
          </div>
          首次使用要下载识别包，请耐心等待；识别在本机进行。
        </div>
      )}

      {phase === 'drafts' && (
        <div className="form">
          <p className="small muted" style={{ margin: 0 }}>
            勾选要导入到 {fmtDateZh(dateKey)} 的条目，认错的行取消勾选即可；导入后仍可逐条编辑。
          </p>
          <div className="card" style={{ padding: 4, boxShadow: 'none' }}>
            {drafts.map((d, i) => (
              <div className="row" key={i} style={{ padding: '10px 10px' }}>
                <button
                  className={`check${checked[i] ? ' on' : ''}`}
                  onClick={() => setChecked((prev) => prev.map((v, j) => (j === i ? !v : v)))}
                  aria-label={checked[i] ? '取消导入' : '导入'}
                >
                  <Icon name="check" />
                </button>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 550, fontSize: 14 }}>{d.title}</div>
                  <div className="small muted">
                    {d.kind === 'event' ? `${d.startHM}${d.endHM ? `–${d.endHM}` : ''} 定时事件` : '临时计划'}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="row" style={{ gap: 10 }}>
            <button className="btn" onClick={() => setPhase('input')}>
              返回
            </button>
            <button
              className="btn primary"
              style={{ flex: 1 }}
              disabled={checked.every((v) => !v)}
              onClick={() => void doImport()}
            >
              <Icon name="plus" size={16} />
              加入（{checked.filter(Boolean).length} 条）
            </button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
