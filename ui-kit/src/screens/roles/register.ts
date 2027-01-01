import type { KitGroup } from '@/screens/registry-types'
import RolesCover from '@/screens/roles/RolesCover'
import RolesLog from '@/screens/roles/RolesLog'
import RolesPeople from '@/screens/roles/RolesPeople'

// One screen per tab of the Roles page (js/roles-page.js, RPG_TABS). A new tab adds its file and its name here.
const group: KitGroup = { screens: { RolesPeople, RolesCover, RolesLog } }
export default group
