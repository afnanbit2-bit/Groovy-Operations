import type { KitGroup } from '@/screens/registry-types'
import NewPO from '@/screens/po/NewPO'
import NewPOList from '@/screens/po/NewPOList'
import PORegistry from '@/screens/po/PORegistry'

const group: KitGroup = { screens: { NewPO, NewPOList, PORegistry } }
export default group
