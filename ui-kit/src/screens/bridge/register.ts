import type { KitGroup } from '@/screens/registry-types'
import BridgeBooking from '@/screens/bridge/BridgeBooking'
import BridgeConnection from '@/screens/bridge/BridgeConnection'
import BridgeParcels from '@/screens/bridge/BridgeParcels'

const group: KitGroup = { screens: { BridgeBooking, BridgeParcels, BridgeConnection } }
export default group
