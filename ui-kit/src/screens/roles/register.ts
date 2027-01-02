import type { KitGroup } from '@/screens/registry-types'
import RolesCover from '@/screens/roles/RolesCover'
import Leaver from '@/screens/roles/Leaver'
import RolesLog from '@/screens/roles/RolesLog'
import RolesPeople from '@/screens/roles/RolesPeople'
import RolesSignup from '@/screens/roles/RolesSignup'

// One screen per tab of the Roles page (js/roles-page.js, RPG_TABS). A new tab adds its file and its name here. RolesSignup is the HR portal's.
const group: KitGroup = { screens: { RolesPeople, RolesCover, Leaver, RolesLog, RolesSignup } }
export default group
