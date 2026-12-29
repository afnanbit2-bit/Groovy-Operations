import '@fontsource-variable/inter'
import './styles/tokens.css'
import './styles/tailwind.css'
import './styles/shell.css'
import './styles/portal.css'
import './styles/phase2.css'
import './styles/phase5.css'
import './styles/leave.css'
import './styles/homeCards.css'
import './styles/logins.css'
import './styles/workerRequests.css'
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { makeRouter } from './router'
import { initSession } from './auth/session'
import { startVersionWatch } from './versionWatch'

initSession()
createApp(App).use(createPinia()).use(makeRouter()).mount('#app')
startVersionWatch()
