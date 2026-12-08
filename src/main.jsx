import { createRoot } from 'react-dom/client'
import App from './App'
import { AppUpdateToast } from './update-toast'
import './styles.css'

createRoot(document.getElementById('root')).render(<><App /><AppUpdateToast /></>)
