// Reports "Search person" type-ahead (components/PersonCombobox.vue). Typing lists matching people (names starting with the text first, then names with a word starting with it);
// picking one sets `pid` (the employee id the report filters on, exactly) and `q` (their name, for display). Typing without picking leaves `pid` empty, so the text still works
// as the old name / id substring search. The list is the people the report already loaded: nothing is read from Firestore here.
import { useEffect, useId, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { suggestPeople, type Person } from '@hrm/logic/reports'
import { Input } from '@kit/components/ui/input'
import { cn } from '@kit/lib/utils'
import { GradeBadge, PAvatar } from './people'

export function PersonCombobox({ people, q, pid, onQ, onPid, testid }: { people: Person[]; q: string; pid: string; onQ: (v: string) => void; onPid: (v: string) => void; testid?: string }) {
  const uid = useId().replace(/:/g, '')
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [act, setAct] = useState(0)
  const picked = !!pid
  const results = picked ? [] : suggestPeople(people, q)
  const showList = open && !picked && !!q.trim()
  const lid = uid + '-list', oid = (i: number) => uid + '-opt' + i

  useEffect(() => {
    const outside = (e: Event) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('click', outside)
    return () => document.removeEventListener('click', outside)
  }, [])
  useEffect(() => { document.getElementById(oid(act))?.scrollIntoView?.({ block: 'nearest' }) }, [act, showList]) // eslint-disable-line react-hooks/exhaustive-deps

  function pick(i: number) {
    const s = results[i]
    if (!s) return
    onQ(s.person.name); onPid(s.person.id); setOpen(false)
  }
  function clear() { onPid(''); onQ(''); setOpen(false); input.current?.focus() }
  function onKey(e: React.KeyboardEvent) {
    const n = results.length
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!showList) return void setOpen(true); setAct((act + 1) % Math.max(n, 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (!showList) return void setOpen(true); setAct((act - 1 + n) % Math.max(n, 1)) }
    else if (e.key === 'Enter') { if (showList && n) { e.preventDefault(); pick(act) } }
    else if (e.key === 'Escape') {
      if (showList) { e.preventDefault(); e.stopPropagation(); setOpen(false) }
      else if (q || pid) { e.preventDefault(); e.stopPropagation(); clear() }
    }
  }
  return (
    <div ref={root} className="relative min-w-44">
      <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input ref={input} value={q} role="combobox" type="text" placeholder="Search person" aria-label="Search person or ID" aria-autocomplete="list" autoComplete="off" className="pl-7 pr-7"
        aria-expanded={showList} aria-controls={lid} aria-activedescendant={showList && results.length ? oid(act) : undefined} data-rf={testid || undefined} data-testid="person-input"
        onChange={(e) => { if (pid) onPid(''); onQ(e.target.value); setAct(0); setOpen(true) }} onFocus={() => setOpen(!!q && !picked)} onKeyDown={onKey} />
      {q || pid ? <button type="button" aria-label="Clear person" data-testid="person-clear" className="absolute right-1.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted" onClick={clear}><X className="size-3" /></button> : null}
      <div id={lid} role="listbox" aria-label="People" data-testid="person-list" hidden={!showList} onMouseDown={(e) => e.preventDefault()} className="absolute left-0 right-0 top-full z-40 mt-1 max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
        {results.length ? results.map((s, i) => (
          <div key={s.person.id} id={oid(i)} role="option" aria-selected={i === act} data-testid="person-opt" data-pid={s.person.id} onMouseMove={() => setAct(i)} onClick={() => pick(i)} className={cn('flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm', i === act && 'bg-muted')}>
            <PAvatar name={s.person.name} size={28} />
            <span className="flex min-w-0 flex-1 flex-col"><b className="truncate">{s.len ? <>{s.person.name.slice(0, s.start)}<mark className="bg-warning-soft text-inherit">{s.person.name.slice(s.start, s.start + s.len)}</mark>{s.person.name.slice(s.start + s.len)}</> : s.person.name}</b><span className="truncate text-xs text-muted-foreground">{s.person.dept}{s.rank === 2 ? ` · ID ${s.person.id}` : ''}</span></span>
            <GradeBadge grade={s.person.grade} size={20} />
          </div>
        )) : <div data-testid="person-empty" className="flex items-center gap-2 px-2 py-2 text-sm"><Search className="size-3.5" /><span>No one matches &ldquo;{q.trim()}&rdquo;<small className="block text-xs text-muted-foreground">Check the spelling or try the first letters of a name.</small></span></div>}
      </div>
      <span className="sr-only" role="status" aria-live="polite">{showList ? (results.length ? results.length + (results.length === 1 ? ' person' : ' people') : 'No one matches') : ''}</span>
    </div>
  )
}
