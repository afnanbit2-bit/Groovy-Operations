import type { KitGroup } from '@/screens/registry-types'
import KitCheck from '@/screens/KitCheck'
import Profile from '@/screens/Profile'
import Activity from '@/screens/Activity'
import Users from '@/screens/Users'
import Monitor from '@/screens/Monitor'
import BugTracker from '@/screens/BugTracker'

const group: KitGroup = { screens: { KitCheck, Profile, Activity, Users, Monitor, BugTracker } }
export default group
