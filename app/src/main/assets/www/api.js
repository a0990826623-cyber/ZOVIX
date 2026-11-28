(function(){
  const KEY_URL="zovix_api_url",KEY_TOKEN="zovix_api_token";
  function baseUrl(){return (localStorage.getItem(KEY_URL)||"").trim().replace(/\/$/,"");}
  function token(){return localStorage.getItem(KEY_TOKEN)||"";}
  async function request(path,options={}){
    const base=baseUrl();
    if(!base)throw new Error("أدخل رابط الخادم أولاً");
    if(!/^https:\/\//i.test(base))throw new Error("يجب استخدام رابط HTTPS آمن");
    const headers={"Content-Type":"application/json",...(options.headers||{})};
    if(token())headers.Authorization="Bearer "+token();
    const response=await fetch(base+path,{...options,headers});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.error||("HTTP "+response.status));
    return data;
  }
  window.ZovixAPI={
    baseUrl,token,
    setBaseUrl(value){const v=String(value||"").trim().replace(/\/$/,"");if(v&&!/^https:\/\//i.test(v))throw new Error("رابط الخادم يجب أن يبدأ بـ https://");localStorage.setItem(KEY_URL,v);},
    async health(){return request("/api/health",{method:"GET",headers:{}});},
    async requestOtp(phone){return request("/api/auth/request-otp",{method:"POST",body:JSON.stringify({phone})});},
    async verifyOtp(phone,code){const result=await request("/api/auth/verify-otp",{method:"POST",body:JSON.stringify({phone,code})});if(result.token)localStorage.setItem(KEY_TOKEN,result.token);return result;},
    async me(){return request("/api/me",{method:"GET"});},
    async chats(){return request("/api/chats",{method:"GET"});},
    async messages(chatId){return request("/api/chats/"+encodeURIComponent(chatId)+"/messages",{method:"GET"});},
    async sendMessage(chatId,body){return request("/api/chats/"+encodeURIComponent(chatId)+"/messages",{method:"POST",body:JSON.stringify({body})});},
    logout(){localStorage.removeItem(KEY_TOKEN);}
  };
})();