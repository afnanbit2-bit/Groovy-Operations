// Profile photo upload: the SAME unsigned preset and cloud the main app uses (js/shared.js:804 uploadToCloudinary; the main app is
// the source of the cloud name and preset, both public by design, no secret). Injectable so tests never hit the network.
// UNVERIFIED from the build sandbox (Cloudinary cannot be reached from here); proven only by the main app's own use of it.
import { useSession } from '@/auth/session'
import { ReadOnlyError } from '@/data/readOnly'

export type PhotoUploader = (file: File) => Promise<string>

export const uploadPhoto: PhotoUploader = async (file) => {
  if (useSession().isQa.value) throw new ReadOnlyError('The upload') // the read-only QA account uploads nothing
  const fd = new FormData()
  fd.append('file', file)
  fd.append('upload_preset', 'groovy-ops')
  const r = await fetch('https://api.cloudinary.com/v1_1/deww4lpym/image/upload', { method: 'POST', body: fd })
  const d = await r.json()
  if (!d.secure_url) throw new Error(d.error?.message || 'Cloudinary upload failed')
  return d.secure_url as string
}
