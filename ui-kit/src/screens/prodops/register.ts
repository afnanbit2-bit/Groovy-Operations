import type { KitGroup } from '@/screens/registry-types'
import ProdOps from '@/screens/ProdOps'
import { warmVm } from '@/screens/prodops-warm'

const group: KitGroup = {
  screens: { ProdOps },
  warm: { ProdOps: () => ({ vm: warmVm, actions: new Proxy({}, { get: () => () => false }) }) },
}
export default group
