
import React from 'react'
import App from './App.jsx'
import { ModalProvider } from './components/ModalManager'
import ErrorBoundary from './components/ErrorBoundary.jsx'

export default function Entry(){
  return (
    <ModalProvider>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </ModalProvider>
  )
}
