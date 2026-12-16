import {afterEach,expect,it,vi} from 'vitest'
import {createAccountMenu} from '../src/lib/account-menu'
let menu
function show(logout=vi.fn()){vi.stubGlobal('matchMedia',vi.fn(()=>({matches:false})));menu=createAccountMenu({me:{id:'test',name:'选手'},accountHref:'/account',onLogout:logout});document.body.append(menu.element);menu.element.open=true;return menu.element}
afterEach(()=>{menu?.dispose();menu?.element.remove();vi.unstubAllGlobals()})
it('keeps touch menu open when Safari removes focus without a next focus target',()=>{const root=show();root.querySelector('summary').dispatchEvent(new FocusEvent('focusout',{bubbles:true,relatedTarget:null}));expect(root.open).toBe(true)})
it('ignores emulated mouse leave on a touch-only screen',()=>{const root=show();root.dispatchEvent(new MouseEvent('mouseleave'));expect(root.open).toBe(true)})
it('still closes when focus moves outside or user taps outside',()=>{const root=show();root.dispatchEvent(new FocusEvent('focusout',{bubbles:true,relatedTarget:document.body}));expect(root.open).toBe(false);root.open=true;document.body.dispatchEvent(new Event('pointerdown',{bubbles:true}));expect(root.open).toBe(false)})
