import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import Project from '../src/pages/Project'
import { ToastProvider } from '../src/components/ui'
import * as flow from '../src/lib/flow'
vi.mock('../src/lib/flow')
let project
const state = () => ({ eligible:true, myTeam: { isMember:true, _id:'t1',name:'测试队',isOwner:true }, project, files:[], window:{start:'2030-01-01',end:'2031-01-01',serverTime:'2030-10-19'} })
const saved = (form, rev) => ({ ...project, ...form, ddcRevision:rev+1, ddcEvidence:Object.fromEntries(['priorWork','onsiteWork','rdkPlan','aiNativePlan'].map(k=>[k,form[k]])) })
beforeEach(()=>{vi.resetAllMocks();project={_id:'p1',name:'测试作品',track:'智能硬件',technologies:[],ddcRevision:1};flow.state.mockImplementation(async()=>state());flow.saveProject.mockImplementation(async(f,r)=>{project=saved(f,r);return {project}});flow.uploadFile.mockResolvedValue({})})
const show=()=>render(<MemoryRouter><ToastProvider><Project/></ToastProvider></MemoryRouter>)
it('autosaves to the API and chains the returned revision',async()=>{show();const field=await screen.findByLabelText(/作品简介/);await userEvent.type(field,'第一版');await waitFor(()=>expect(flow.saveProject).toHaveBeenCalledTimes(1),{timeout:2500});expect(flow.saveProject.mock.calls[0][1]).toBe(1);await userEvent.type(field,'新增');await waitFor(()=>expect(flow.saveProject).toHaveBeenCalledTimes(2),{timeout:2500});expect(flow.saveProject.mock.calls[1][1]).toBe(2)})
it('keeps edits typed during an outstanding save and saves them next',async()=>{let resolve;flow.saveProject.mockImplementationOnce((f,r)=>new Promise(done=>{resolve=()=>{project=saved(f,r);done({project})}}));show();const field=await screen.findByLabelText(/作品简介/);await userEvent.type(field,'先写');await waitFor(()=>expect(flow.saveProject).toHaveBeenCalledTimes(1),{timeout:2500});await userEvent.type(field,'再写');await act(async()=>resolve());expect(field).toHaveValue('先写再写');await waitFor(()=>expect(flow.saveProject).toHaveBeenCalledTimes(2),{timeout:2500});expect(flow.saveProject.mock.calls[1][0].summary).toBe('先写再写');expect(flow.saveProject.mock.calls[1][1]).toBe(2)})
it('saves before uploading and passes the saved revision to upload',async()=>{show();await userEvent.type(await screen.findByLabelText(/作品简介/),'先保存再上传');await userEvent.upload(screen.getByLabelText('选择附件'),new File(['%PDF-data'],'note.pdf',{type:'application/pdf'}));await waitFor(()=>expect(flow.uploadFile).toHaveBeenCalled());expect(flow.saveProject.mock.invocationCallOrder[0]).toBeLessThan(flow.uploadFile.mock.invocationCallOrder[0]);expect(flow.uploadFile.mock.calls[0][1]).toBe(2)})
it('pauses autosave after a version conflict without discarding local edits',async()=>{flow.saveProject.mockRejectedValue(Object.assign(new Error('conflict'),{code:'VERSION_CONFLICT'}));show();const field=await screen.findByLabelText(/作品简介/);await userEvent.type(field,'保留输入');await screen.findByText('作品已在其他页面更新',{}, {timeout:2500});await userEvent.type(field,'更多');await new Promise(r=>setTimeout(r,1100));expect(flow.saveProject).toHaveBeenCalledTimes(1);expect(field).toHaveValue('保留输入更多')})
