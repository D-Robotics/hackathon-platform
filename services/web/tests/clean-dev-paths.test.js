import { afterEach, expect, it, vi } from 'vitest'
afterEach(()=>{vi.unstubAllEnvs();vi.resetModules()})
it.each([
 ['/dev/','/dev','/dev','/dev',true],
 ['/','','','',true],
 ['/app/','','','',false],
])('keeps site, API and application prefixes correct at %s',async(base,site,api,normal,clean)=>{
 vi.stubEnv('BASE_URL',base);vi.resetModules();const cfg=await import('../src/lib/config');expect(cfg.SITE_PATH).toBe(site);expect(cfg.PUBLIC_PATH).toBe(api);expect(cfg.NORMAL_APP_PATH).toBe(normal);expect(cfg.CLEAN_PATHS).toBe(clean)
})
