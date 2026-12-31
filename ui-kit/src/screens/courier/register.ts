import type { KitGroup } from '@/screens/registry-types'
import CourierReports from '@/screens/CourierReports'
import Postex from '@/screens/Postex'
import CourierSettings from '@/screens/courier/CourierSettings'
import PostexCod from '@/screens/courier/PostexCod'
import PostexPipeline from '@/screens/courier/PostexPipeline'
import PostexReceipts from '@/screens/courier/PostexReceipts'
import { warmCourierVm } from '@/screens/courier-warm'

const group: KitGroup = {
  screens: { CourierReports, Postex, CourierSettings, PostexPipeline, PostexCod, PostexReceipts },
  warm: { CourierReports: () => ({ vm: warmCourierVm, actions: new Proxy({}, { get: () => () => false }) }) },
}
export default group
