import type { KitGroup } from '@/screens/registry-types'
import StoreLedger from '@/screens/accounts/StoreLedger'
import StoreVendors from '@/screens/accounts/StoreVendors'
import StoreRunner from '@/screens/accounts/StoreRunner'
import StoreCategory from '@/screens/accounts/StoreCategory'
import StoreVendor from '@/screens/accounts/StoreVendor'
import StoreConsumables from '@/screens/accounts/StoreConsumables'
import StoreReview from '@/screens/accounts/StoreReview'
import WarehouseSales from '@/screens/accounts/WarehouseSales'

const group: KitGroup = { screens: { WarehouseSales, StoreLedger, StoreVendors, StoreRunner, StoreCategory, StoreVendor, StoreConsumables, StoreReview } }
export default group
