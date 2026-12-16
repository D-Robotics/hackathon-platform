import { useEffect, useRef } from 'react'
import { createAccountMenu } from '../lib/account-menu'
import '../styles/account-menu.css'
export default function AccountMenu(props) {
  const ref = useRef(null)
  const { me, access, accountHref, homeHref, onLogout } = props
  useEffect(() => {
    const menu = createAccountMenu({ me, access, accountHref, homeHref, onLogout })
    ref.current.replaceChildren(menu.element)
    return () => menu.dispose()
  }, [me, access, accountHref, homeHref, onLogout])
  return <div ref={ref} />
}
