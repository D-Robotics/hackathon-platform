import { render, act, cleanup } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import FollowingColumns from '../src/components/FollowingColumns'
let resized
let heights = [400,900]
const width = window.innerWidth, height = window.innerHeight
function setup() {
 vi.stubGlobal('ResizeObserver', class { constructor(callback) { resized = callback } observe() {} disconnect() {} })
 vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () { return { height: heights[this.dataset.column] || 0 } })
 window.innerWidth=1440; window.innerHeight=800
 return render(<FollowingColumns><section data-column="0"/><section data-column="1"/></FollowingColumns>).container.firstChild
}
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();window.innerWidth=width;window.innerHeight=height;heights=[400,900]})
it('follows the shorter column and changes sides when content resizes',()=>{
 const root=setup();expect(root.dataset.following).toBe('left');expect(root.style.getPropertyValue('--following-top')).toBe('112px')
 act(()=>{heights=[1200,900];resized()});expect(root.dataset.following).toBe('right')
 expect(root.style.getPropertyValue('--following-top')).toBe('-124px')
})
it('disables following on mobile and for equal-height columns',()=>{
 const root=setup();act(()=>{window.innerWidth=390;window.dispatchEvent(new Event('resize'))});expect(root.dataset.following).toBe('')
 act(()=>{window.innerWidth=1440;heights=[900,900];window.dispatchEvent(new Event('resize'))});expect(root.dataset.following).toBe('')
})
