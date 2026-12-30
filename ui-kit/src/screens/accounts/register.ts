import type { KitGroup } from '@/screens/registry-types'
import StoreLedger from '@/screens/accounts/StoreLedger'
import StoreVendors from '@/screens/accounts/StoreVendors'
import WarehouseSales from '@/screens/accounts/WarehouseSales'

const group: KitGroup = { screens: { WarehouseSales, StoreLedger, StoreVendors } }
export default group
