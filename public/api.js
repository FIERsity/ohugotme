export function withCursor(url, state) {
  if (!state?.game) return url;
  const params = new URLSearchParams({
    version:state.version, game:state.game, history:state.history?.length || 0
  });
  return url + '?' + params;
}

export async function api(url, body) {
  const options = body ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {};
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),12000);
  try{
    const response=await fetch(url,{...options,signal:controller.signal});
    const data=await response.json();
    if(!response.ok)throw Object.assign(new Error(data.error || '连接失败，请重试'),{status:response.status});
    return data;
  }finally{clearTimeout(timeout)}
}
