// The page the Studio server serves: the Studio on the server's routes, in a plain browser tab.
import 'canvas4agents/react/styles.css'
import '../src/styles.css'
import './page.css'
import { httpStudioApi } from '../src/ui/http-api.js'
import { mountStudio } from '../src/ui/mount.js'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root')
mountStudio(root, { api: httpStudioApi() })
