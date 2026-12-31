import type { KitGroup } from '@/screens/registry-types'
import NewPO from '@/screens/po/NewPO'
import NewPOList from '@/screens/po/NewPOList'
import PORegistry from '@/screens/po/PORegistry'
import LibraryTrims from '@/screens/po/LibraryTrims'
import CuttingList from '@/screens/po/CuttingList'
import CuttingSheet from '@/screens/po/CuttingSheet'
import CuttingEntry from '@/screens/po/CuttingEntry'

const group: KitGroup = {
  screens: { NewPO, NewPOList, PORegistry, LibraryTrims, CuttingList, CuttingSheet, CuttingEntry },
}
export default group
