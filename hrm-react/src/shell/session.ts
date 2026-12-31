import { useSession } from '@hrm/auth/session'

/** hrm-portal's session singleton (computeds over one reactive state). Created once; read it with useVue(). */
export const session = useSession()
