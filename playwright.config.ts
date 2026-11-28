import { defineConfig } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default defineConfig({
  testDir:'e2e',
  testMatch:'**/*.spec.ts',
  timeout:90_000,
  use:{baseURL:'http://127.0.0.1:3228', channel:process.env.PLAYWRIGHT_CHANNEL},
  projects:[
    {name:'desktop',use:{viewport:{width:1440,height:900}}},
    {name:'mobile',use:{viewport:{width:390,height:844},isMobile:true,hasTouch:true}},
  ],
  webServer:{
    command:'node dist/server.mjs',url:'http://127.0.0.1:3228/healthz',
    env:{PORT:'3228',HOST:'127.0.0.1',VERCEL:'',SUPABASE_URL:'',SUPABASE_SERVICE_ROLE_KEY:'',
      PUBLIC_ORIGIN:'',SITESATHI_DB_PATH:join(tmpdir(),'sitesathi-playwright-'+process.pid+'.sqlite')},
  },
});
