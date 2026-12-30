// Returns scan: the words of the status line and the exported list. No rules here: what may be saved, and how, is js/warehouse-returns.js.

export const RESULT = {
  received: { word: 'Received', tone: 'ok' },
  already: { word: 'Already received', tone: 'check' },
  invalid: { word: 'Not a valid CN', tone: 'problem' },
  badcn: { word: 'Cannot be recorded', tone: 'problem' },
  voided: { word: 'Voided', tone: 'wait' },
}

export const RESTOCK = [['', 'Decide later'], ['stock', 'Put back in stock'], ['no', 'Do not restock']]

const WORD = { ready: 'Ready', wait: 'Waiting', ok: 'OK', check: 'Check', problem: 'Problem' }

/** The line under the scan box: {tone, word, text}. tone: ready | wait | ok | check | problem. */
export function statusLine(s) {
  const out = (tone, text) => ({ tone, word: WORD[tone], text })
  const c = s.card
  if (s.offline) return out('problem', 'No connection. Nothing is saved until it is back.')
  if (s.look) return out('ready', 'View only. This account cannot receive parcels.')
  if (!c) return out('ready', 'Ready to scan.')
  const nr = c.cn || c.input
  switch (c.kind) {
    case 'loading': return out('wait', (c.busy ? 'Saving ' : 'Looking up ') + nr)
    case 'saved': return out('ok', 'Received ' + nr + '. Ready for the next box.')
    case 'already': return out('check', nr + (c.twice ? ' was scanned twice.' : ' was received before.') + ' Nothing was saved.')
    case 'choose': return out('check', 'More than one parcel. Pick the box in your hands.')
    case 'notfound': return c.other ? out('problem', nr + ' is from another courier. Nothing was saved.') : out('check', nr + ' is not on PostEx. Nothing was saved.')
    case 'ready':
      if (c.busy) return out('wait', 'Saving ' + nr)
      if (c.msg) return out('problem', 'Not saved. See the message below.')
      if (c.ask && !c.asked) return out('check', 'PostEx does not show ' + nr + ' as returned. Is the box here?')
      if (c.denim) return out('wait', 'Count the Babar lines, then press Receive.')
      if (c.unmatched) return out('wait', 'Write what this parcel is, then press Receive.')
      return out('wait', 'Press Enter to receive ' + nr + '.')
    default: return out('problem', 'Nothing was saved.')
  }
}

/** The session list as a CSV file. A cell that starts like a formula gets a quote before it, so a spreadsheet shows it as text. */
export function sessionCsv(rows) {
  const cell = v => {
    let t = String(v == null ? '' : v)
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t
  }
  const mark = r => [r.denim && 'Denim (Babar)', r.damaged && 'Damaged', r.unmatched && 'Not on PostEx', r.again && 'Received again'].filter(Boolean).join('; ')
  const lines = rows.map(r => [r.when, r.cn, r.order, r.city, r.what, (RESULT[r.state] || {}).word || r.state, mark(r)])
  return [['Time', 'CN', 'Order', 'City', 'What was in it', 'Result', 'Marks']].concat(lines).map(l => l.map(cell).join(',')).join('\r\n') + '\r\n'
}
