// Managed desktop sandboxes can block the browser's direct loopback navigation.
// Render the production assets and forward the page's API calls to the real server.
import { readFile, readdir } from 'node:fs/promises';

export async function managedRelay(browser, origin) {
  const assets=await readdir('dist/web/assets');
  const asset=ext=>readFile('dist/web/assets/'+assets.find(name=>name.endsWith(ext)),'utf8');
  const [script,css]=await Promise.all([asset('.js'),asset('.css')]);
  const cookies=new Map();
  let init, mounted=false;
  browser.install=fn=>{init=fn;};
  browser.on('Runtime.bindingCalled',async ({name,payload})=>{
    if(name!=='httpRequest') return;
    const {id,path,options}=JSON.parse(payload);
    try {
      const target=new URL(path,origin);
      if(target.origin!==origin) throw Error('Unexpected URL '+path);
      const cookie=[...cookies].map(([k,v])=>k+'='+v).join('; ');
      const response=await fetch(target,{...options,headers:{...options.headers,cookie,origin}});
      for(const header of response.headers.getSetCookie()) {
        const pair=header.split(';')[0], index=pair.indexOf('=');
        cookies.set(pair.slice(0,index),pair.slice(index+1));
      }
      await browser.evaluate((id,body,status)=>window.__responses.get(id)(new Response(body,{status})),id,await response.text(),response.status);
    } catch(error){browser.errors.push(String(error));}
  });
  await browser.send('Runtime.addBinding',{name:'httpRequest'});
  browser.open=async ()=>{
    const preferences=mounted ? await browser.evaluate(()=>window.__preferences):{};
    if(mounted) await browser.send('Page.navigate',{url:'about:blank'});
    await browser.evaluate((css,preferences)=>{
      window.__preferences=preferences;
      Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:key=>window.__preferences[key]??null,setItem:(key,value)=>window.__preferences[key]=value}});
      const root=document.createElement('div');root.id='root';document.body.replaceChildren(root);
      const style=document.createElement('style');style.textContent=css;document.head.appendChild(style);
      const meta=document.createElement('meta');meta.name='viewport';meta.content='width=device-width, initial-scale=1';document.head.appendChild(meta);
      window.__responses=new Map();
      let sequence=0;
      window.fetch=(path,options={})=>new Promise(resolve=>{
        const id=++sequence;
        window.__responses.set(id,response=>{window.__responses.delete(id);resolve(response);});
        window.httpRequest(JSON.stringify({id,path,options:{method:options.method,headers:options.headers,body:options.body}}));
      });
    },css,preferences);
    await browser.evaluate(init);
    const result=await browser.send('Runtime.evaluate',{expression:'(()=>{'+script+'})()'});
    if(result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);
    mounted=true;
  };
}
