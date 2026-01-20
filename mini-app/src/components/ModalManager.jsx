
import React, { createContext, useContext, useState } from 'react'

const ModalContext = createContext(null)
export const useModal = () => useContext(ModalContext)

export function ModalProvider({ children }){
  const [node, setNode] = useState(null)
  const openModal = (n) => setNode(n)
  const closeModal = () => setNode(null)

  return (
    <ModalContext.Provider value={{ openModal, closeModal }}>
      {children}
      {node}
    </ModalContext.Provider>
  )
}
