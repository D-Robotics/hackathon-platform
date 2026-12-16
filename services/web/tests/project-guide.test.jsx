import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import * as ddc from '../src/lib/ddc'
vi.mock('../src/lib/ddc')
import ProjectGuide from '../src/pages/public/ProjectGuide'
it('explains actual limits and links to submission and gallery', async () => {
 ddc.registrationWindow.mockResolvedValue({ galleryOpen: true })
 render(<MemoryRouter><ProjectGuide /></MemoryRouter>)
 expect(screen.getByRole('heading',{level:1,name:'作品提交指南'})).toBeVisible()
 expect(document.querySelectorAll('.guide-fields h3')).toHaveLength(15)
 expect(screen.getByText('必填 · 1–8 个文件')).toBeVisible()
 expect(screen.getByRole('link',{name:'怎么提交'})).toHaveAttribute('aria-current','location')
 expect(screen.getAllByText(/200 字/).length).toBeGreaterThan(0)
 expect(screen.getByText(/ZIP 选填/)).toBeVisible()
 expect(screen.getByText('一张封面，两种展示')).toBeVisible()
 expect(screen.getByText('1280 × 720')).toBeVisible()
 expect(screen.getByText(/公开可访问的演示视频链接/)).toBeVisible()
 expect(screen.getByRole('link',{name:'前往提交作品'})).toHaveAttribute('href','/project')
 expect(await screen.findByRole('link',{name:'浏览作品展厅'})).toHaveAttribute('href','/gallery')
})
