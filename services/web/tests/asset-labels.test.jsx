import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import AssetLabels from '../src/pages/admin/AssetLabels'
import { packMonochrome } from '../src/lib/asset-label-print'
let calls
const response = body => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
beforeEach(() => { calls=[]; vi.stubGlobal('fetch',vi.fn(async path=>{const url=new URL(path,'http://localhost');calls.push({path:url.pathname,query:Object.fromEntries(url.searchParams)});const items=url.pathname.endsWith('/models')?[{id:'m1',name:'Robotics'}]:[{id:'a1',code:'B1-0001',qr:'DDC:A:one'},{id:'a2',code:'B1-0002',qr:'DDC:A:two'}];return response({items,pagination:{total:items.length,page:1,hasMore:false}})})) })
afterEach(()=>vi.unstubAllGlobals())
it('requires selecting devices before printing and can select only one label',async()=>{
 render(<MemoryRouter initialEntries={['/admin/materials/labels?model=m1']}><Routes><Route path="/admin/materials/labels" element={<AssetLabels/>}/></Routes></MemoryRouter>)
 expect(await screen.findByRole('heading',{name:'设备标签 · Robotics'})).toBeVisible()
 expect(screen.getByRole('img',{name:'B1-0001 的设备标签'})).toBeVisible()
 expect(screen.getByRole('button',{name:'下载 DL-888T 文件（0 张）'})).toBeDisabled()
 await userEvent.click(screen.getByRole('checkbox',{name:'选择 B1-0001'}))
 expect(screen.getByRole('button',{name:'下载 DL-888T 文件（1 张）'})).toBeEnabled()
 expect(screen.getByRole('checkbox',{name:'选择 B1-0002'})).not.toBeChecked()
 await waitFor(()=>expect(calls.find(c=>c.path.endsWith('/assets'))?.query).toMatchObject({modelId:'m1',state:'inUse'}))
})
it('packs high-contrast dots with TSPL polarity and row order',()=>{
 const pixels=new Uint8ClampedArray(8*2*4).fill(255);pixels.set([0,0,0,255],0);pixels.set([0,0,0,255],(8+7)*4)
 expect([...packMonochrome(pixels,8,2)]).toEqual([0x7f,0xfe])
})

it('selects exactly the devices just added and keeps older stock out of the batch view',async()=>{
 render(<MemoryRouter initialEntries={[{pathname:'/admin/materials/labels',search:'?model=m1',state:{addedAssetIds:['a2']}}]}><Routes><Route path="/admin/materials/labels" element={<AssetLabels/>}/></Routes></MemoryRouter>)
 expect(await screen.findByText('已入库 1 件，已显示 1 件本次设备。',{exact:false})).toBeVisible()
 expect(screen.getByRole('checkbox',{name:'选择 B1-0002'})).toBeChecked()
 expect(screen.queryByRole('checkbox',{name:'选择 B1-0001'})).toBeNull()
 expect(screen.getByRole('button',{name:'下载 DL-888T 文件（1 张）'})).toBeEnabled()
})
