import { createContext, useContext } from 'react'

export const EmployeeWorkContext = createContext(null)

export function useEmployeeWork() {
  const work = useContext(EmployeeWorkContext)
  if (!work) throw new Error('Employee tasks require EmployeeWorkProvider.')
  return work
}
