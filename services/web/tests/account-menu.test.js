import { expect, it, vi } from 'vitest'
import { createAccountMenu } from '../src/lib/account-menu'
it('keeps the hover-opened account menu open on the first click and closes on the next', () => {
 vi.stubGlobal('matchMedia',vi.fn(()=>({matches:true})))
 const menu=createAccountMenu({me:{id:'test',name:'选手'},accountHref:'/account',onLogout:vi.fn()})
 document.body.append(menu.element)
 menu.element.dispatchEvent(new MouseEvent('mouseenter'))
 const summary=menu.element.querySelector('summary')
 summary.click();expect(menu.element.open).toBe(true)
 summary.click();expect(menu.element.open).toBe(false)
 menu.dispose();menu.element.remove();vi.unstubAllGlobals()
})
it('supports hover, escape, outside click and explicit account/home/logout actions', async () => {
 vi.stubGlobal('matchMedia',vi.fn(()=>({matches:true})))
 const logout=vi.fn();const menu=createAccountMenu({me:{id:'community|123',name:'用户',email:'u@example.test'},accountHref:'/dev/app/account',homeHref:'/dev/',onLogout:logout});document.body.append(menu.element)
 menu.element.dispatchEvent(new MouseEvent('mouseenter'));expect(menu.element.open).toBe(true)
 expect([...menu.element.querySelectorAll('a')].map(a=>a.getAttribute('href'))).toEqual(['/dev/app/account'])
 expect(menu.element.textContent).toContain('community|123')
 menu.element.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));expect(menu.element.open).toBe(false)
 menu.element.open=true;document.body.dispatchEvent(new Event('pointerdown',{bubbles:true}));expect(menu.element.open).toBe(false)
 menu.element.querySelector('summary').click();expect(menu.element.open).toBe(true)
 menu.element.querySelector('[data-logout]').click();expect(logout).toHaveBeenCalledTimes(1)
 menu.dispose();menu.element.remove();vi.unstubAllGlobals()
})

it.each([[{}, '普通用户'], [{admin:true}, '组织方'], [{staff:true,judge:true}, '工作人员 · 评委'], [{approved:true}, '参赛者']])('shows identity separately from the name: %j', (access, role) => {
 const menu=createAccountMenu({me:{id:'community|123',name:'小林'},access,accountHref:'/dev/app/account',homeHref:'/dev/',onLogout:vi.fn()});
 expect(menu.element.querySelector('summary').textContent).toBe('小林 ▾');expect(menu.element.textContent).toContain('身份：'+role);menu.dispose()
})

it('copies platform identity with feedback and identifies the owner', async () => {
 const copy=vi.fn().mockResolvedValue();Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:copy}})
 const menu=createAccountMenu({me:{id:'demo|admin',name:'负责人'},access:{owner:true,admin:true},accountHref:'/dev/account',onLogout:vi.fn()})
 document.body.append(menu.element);menu.element.querySelector('[aria-label="复制 User ID"]').click()
 await vi.waitFor(()=>expect(copy).toHaveBeenCalledWith('demo|admin'))
 expect(menu.element.textContent).toContain('已复制');expect(menu.element.textContent).toContain('活动所有者');expect(menu.element.textContent).not.toContain('返回活动首页')
 menu.dispose();menu.element.remove()
})
