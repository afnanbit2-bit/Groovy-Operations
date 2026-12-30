import type { KitGroup } from '@/screens/registry-types'
import StoreLedger from '@/screens/accounts/StoreLedger'
import WarehouseSales from '@/screens/accounts/WarehouseSales'

const group: KitGroup = { screens: { WarehouseSales, StoreLedger } }
export default group
