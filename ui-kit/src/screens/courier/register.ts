import type { KitGroup } from '@/screens/registry-types'
import CourierReports from '@/screens/CourierReports'
import Postex from '@/screens/Postex'
import { warmCourierVm } from '@/screens/courier-warm'

const group: KitGroup = {
  screens: { CourierReports, Postex },
  warm: { CourierReports: () => ({ vm: warmCourierVm, actions: new Proxy({}, { get: () => () => false }) }) },
}
export default group
