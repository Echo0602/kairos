import { useState } from 'react'
import { useStore } from '@/data/store'
import { addDaysKey, fmtDateZh } from '@/lib/date'
import { entryTitle, type PlanEntry } from '@/lib/plan'
import { Icon } from './Icon'
import { Sheet } from './Sheet'
import { useToast } from '@/hooks/toast'

export function CarrySheet({
  entries,
  dateKey,
  onClose,
}: {
  entries: PlanEntry[]
  dateKey: string
  onClose: () => void
}) {
  const store = useStore()
  const toast = useToast()
  const [checked, setChecked] = useState<boolean[]>(entries.map(() => true))
  const next = addDaysKey(dateKey, 1)

  const run = async () => {
    const picked = entries.filter((_, i) => checked[i])
    if (picked.length === 0) return
    for (const e of picked) {
      if (e.type === 'item') await store.updateItem({ ...e.item, dateKey: next })
      else if (e.type === 'task') await store.saveTodo({ ...e.todo, dueDate: next })
    }
    toast(`已迁移 ${picked.length} 条到 ${fmtDateZh(next)}`)
    onClose()
  }

  return (
    <Sheet title={`迁移到 ${fmtDateZh(next)}`} onClose={onClose}>
      <div className="form">
        <p className="small muted" style={{ margin: 0 }}>
          勾选今天没做完、想挪到明天的事。定时事件跟着自己的时间和重复规则走，不在迁移范围；
          没去成的课可以自己补一条临时项。
        </p>
        <div className="card" style={{ padding: 4, boxShadow: 'none' }}>
          {entries.map((e, i) => (
            <div className="row" key={e.id} style={{ padding: '10px 10px' }}>
              <button
                className={`check${checked[i] ? ' on' : ''}`}
                onClick={() => setChecked((prev) => prev.map((v, j) => (j === i ? !v : v)))}
                aria-label={checked[i] ? '取消迁移' : '迁移'}
              >
                <Icon name="check" />
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 550, fontSize: 14 }}>{entryTitle(e)}</div>
                <div className="small muted">{e.type === 'task' ? '截止任务' : '临时计划'}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="row" style={{ gap: 10 }}>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button
            className="btn primary"
            style={{ flex: 1 }}
            disabled={checked.every((v) => !v)}
            onClick={() => void run()}
          >
            <Icon name="check" size={16} />
            迁移（{checked.filter(Boolean).length} 条）
          </button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          迁移只改日期；原日期的完成度会按剩余条目重新计算。
        </p>
      </div>
    </Sheet>
  )
}
