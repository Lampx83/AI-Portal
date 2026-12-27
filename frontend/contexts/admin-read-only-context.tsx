"use client"

import { createContext, useContext } from "react"

/** true khi người dùng chỉ được xem trang quản trị. */
export const AdminReadOnlyContext = createContext(false)
export const useAdminReadOnly = () => useContext(AdminReadOnlyContext)
