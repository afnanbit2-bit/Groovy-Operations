// WhatsApp hand-over (auth-plan.md 3.2 step 5: a manual wa.me link, no WhatsApp API). The message goes ONLY to the number ON FILE
// (the employee record), never to the number the worker typed on the sign-up form.

/** '0300 0000000' to '923000000000' (Pakistan mobile). '' when there are not enough digits to be a number. */
export function waNumber(onFile: string): string {
  let d = String(onFile || '').replace(/\D+/g, '')
  if (d.startsWith('0092')) d = d.slice(2)
  else if (d.startsWith('0')) d = '92' + d.slice(1)
  return d.length >= 11 ? d : ''
}

export function waText(name: string, username: string, code: string): string {
  return `Hi ${name}, your GROOVY username is ${username} and your activation code is ${code}. The code works once and expires in 48 hours.`
}

export function waLink(onFile: string, text: string): string {
  const n = waNumber(onFile)
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : ''
}

/** True when the typed number and the number on file are different people's digits (mock: shows an amber banner). */
export function numbersDiffer(typed: string, onFile: string): boolean {
  if (!onFile) return false
  return typed.replace(/\s+/g, '').toLowerCase() !== onFile.replace(/\s+/g, '').toLowerCase()
}
