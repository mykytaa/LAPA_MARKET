
import React from 'react'

try{ if(window.Telegram?.WebApp){ window.Telegram.WebApp.ready(); window.Telegram.WebApp.expand(); } }catch(e){}
import './styles/global.css'
import { createRoot } from 'react-dom/client'
import Entry from './Entry.jsx'

createRoot(document.getElementById('root')).render(<Entry />)
